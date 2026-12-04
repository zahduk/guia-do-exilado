"""Headless JSON-lines sidecar exposing ExileLens's PoB2 evaluation engine to Electron.

Runs without PySide6/Qt: reads one JSON request per line from stdin and writes one JSON
response per line to the original stdout handle while redirecting Python stdout to stderr.
"""

from __future__ import annotations

import base64
from dataclasses import asdict, is_dataclass
from enum import Enum
import io
import json
import logging
import os
from pathlib import Path
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from typing import Any


def _configure_stdio() -> Any:
    """Force UTF-8 on stdio and isolate the JSON-lines stdout channel at OS fd level."""
    for name in ("stdin", "stdout", "stderr"):
        stream = getattr(sys, name, None)
        if stream is None:
            continue
        try:
            if hasattr(stream, "reconfigure"):
                kwargs: dict[str, Any] = {"encoding": "utf-8", "errors": "replace"}
                if name != "stdin":
                    kwargs["write_through"] = True
                stream.reconfigure(**kwargs)
        except Exception:
            pass

    # Duplicate OS fd 1 for JSON-lines responses and point C-level fd 1 (used by
    # lua51.dll / PoB ConPrintf) to fd 2 (stderr) so Lua output never corrupts stdout.
    proto_out: Any = None
    try:
        stdout_fd = sys.stdout.fileno() if sys.stdout is not None else 1
        stderr_fd = sys.stderr.fileno() if sys.stderr is not None else 2
        proto_fd = os.dup(stdout_fd)
        os.dup2(stderr_fd, stdout_fd)
        proto_out = os.fdopen(proto_fd, "w", encoding="utf-8", errors="replace", buffering=1)
    except Exception:
        proto_out = sys.stdout

    if getattr(sys, "frozen", False):
        for name in ("stdout", "stderr"):
            stream = getattr(sys, name, None)
            if stream is not None and hasattr(stream, "buffer"):
                try:
                    setattr(
                        sys,
                        name,
                        io.TextIOWrapper(
                            stream.buffer,
                            encoding="utf-8",
                            errors="replace",
                            write_through=True,
                        ),
                    )
                except Exception:
                    pass

    if sys.stderr is not None:
        sys.stdout = sys.stderr
    return proto_out


_PROTO_OUT = sys.stdout

logging.basicConfig(
    stream=sys.stderr,
    level=logging.INFO,
    format="%(asctime)s [pob-sidecar] %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("pob_sidecar")


def _ensure_exilelens_on_path() -> None:
    """Ensure ``exilelens`` is importable in dev mode without touching frozen bundles."""
    if getattr(sys, "frozen", False):
        return
    candidates: list[Path] = []
    env_src = (os.environ.get("EXILELENS_SRC") or "").strip()
    if env_src:
        candidates.append(Path(env_src).expanduser())
    # Default layout: <workspace>/guia-do-exilado/electron/pob-sidecar/bridge_server.py
    candidates.append(Path(__file__).resolve().parents[3] / "ExileLens" / "src")
    for path in candidates:
        if path.is_dir():
            text = str(path)
            if text not in sys.path:
                sys.path.insert(0, text)
            break


_ensure_exilelens_on_path()

_SIDECAR_DIR = str(Path(__file__).resolve().parent)
if _SIDECAR_DIR not in sys.path:
    sys.path.insert(0, _SIDECAR_DIR)

from trader import (  # noqa: E402
    handle_trader_detect_slot,
    handle_trader_evaluate_results,
    handle_trader_generate_query,
    handle_trader_get_meta,
    handle_trader_list_slot_mods,
    handle_trader_parse_url,
)

from exilelens import __version__ as EXILELENS_VERSION  # noqa: E402
from exilelens.baseline import item_set_wire_value  # noqa: E402
from exilelens.config import (  # noqa: E402
    PobConfig,
    detect_pob_identity,
    validate_pob_path,
)
from exilelens.engine import Engine  # noqa: E402
from exilelens.errors import EngineError, NoBuildLoaded, PobPathInvalid  # noqa: E402
from exilelens.items.cache import ItemPipelineCache  # noqa: E402
from exilelens.items.decision import build_decision_summary  # noqa: E402
from exilelens.items.evaluation import evaluate_item  # noqa: E402
from exilelens.items.presentation import PopupDensity, build_presentation  # noqa: E402
from exilelens.items.raw_input import ItemInputSource  # noqa: E402
from exilelens.items.slots import is_jewel_socket_pob_slot, jewel_socket_display_label  # noqa: E402
from exilelens.pob_discovery import (  # noqa: E402
    PobInstallationCandidate,
    detect_common_pob_installation,
    find_pob_installation,
)

MAX_POBBIN_BYTES = 5 * 1024 * 1024
MAX_IMPORT_XML_BYTES = 20 * 1024 * 1024
ALLOWED_POBBIN_HOSTS = frozenset({"pobb.in", "www.pobb.in"})


def _json_default(obj: Any) -> Any:
    if isinstance(obj, Path):
        return str(obj)
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, set):
        return sorted(obj)
    if is_dataclass(obj) and not isinstance(obj, type):
        return asdict(obj)
    return str(obj)


def _write_json(payload: dict[str, Any]) -> None:
    line = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=_json_default)
    _PROTO_OUT.write(line + "\n")
    _PROTO_OUT.flush()


def _serialize_candidate(candidate: PobInstallationCandidate | None) -> dict[str, Any] | None:
    if candidate is None:
        return None
    return {
        "path": str(candidate.path),
        "version": candidate.version,
        "layout": candidate.layout,
        "source": candidate.source,
        "identity_status": candidate.identity_status,
        "display": candidate.display(),
    }


def _normalize_context(value: Any) -> str:
    ctx = str(value or "MAP").strip().upper()
    return ctx if ctx in {"MAP", "BOSS"} else "MAP"


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Allow redirects only within the pobb.in host allowlist."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        parsed = urllib.parse.urlparse(newurl)
        if parsed.scheme.lower() != "https" or (parsed.hostname or "").lower() not in ALLOWED_POBBIN_HOSTS:
            raise urllib.error.URLError(f"Redirect to disallowed host blocked: {parsed.hostname or newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _fetch_pobbin_xml(url: str) -> str:
    parsed = urllib.parse.urlparse(url.strip())
    if parsed.scheme.lower() != "https":
        raise ValueError("Only https://pobb.in URLs are supported")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_POBBIN_HOSTS:
        raise ValueError(f"Host '{host or url}' is not allowed; expected pobb.in")
    clean_path = parsed.path.strip("/")
    if not clean_path:
        raise ValueError("Missing build ID in pobb.in URL")
    if not clean_path.endswith("/raw"):
        clean_path = f"{clean_path}/raw"
    target = f"https://pobb.in/{clean_path}"
    req = urllib.request.Request(
        target,
        headers={"User-Agent": "GuiaDoExilado-PoBSidecar/1.0"},
        method="GET",
    )
    opener = urllib.request.build_opener(_NoRedirectHandler())
    with opener.open(req, timeout=10) as resp:
        data = resp.read(MAX_POBBIN_BYTES + 1)
    if len(data) > MAX_POBBIN_BYTES:
        raise ValueError("Downloaded pobb.in payload exceeds 5 MB limit")
    return data.decode("utf-8", errors="replace")


def _decode_pob_code(code: str) -> str:
    compact = "".join(code.split())
    if not compact:
        raise ValueError("PoB export code is empty")
    normalized = compact.replace("-", "+").replace("_", "/")
    padding = (-len(normalized)) % 4
    if padding:
        normalized += "=" * padding
    raw = base64.b64decode(normalized, validate=True)
    decomp = zlib.decompressobj()
    xml_bytes = decomp.decompress(raw, MAX_IMPORT_XML_BYTES + 1)
    if len(xml_bytes) > MAX_IMPORT_XML_BYTES or decomp.unconsumed_tail:
        raise ValueError("Decompressed PoB XML exceeds 20 MB limit")
    return xml_bytes.decode("utf-8", errors="replace")


def _parse_and_extract_build_meta(xml_text: str) -> tuple[bytes, dict[str, str]]:
    stripped = xml_text.strip()
    root = ET.fromstring(stripped)
    root_tag = root.tag.rsplit("}", 1)[-1]
    if root_tag not in {"PathOfBuilding", "PathOfBuilding2"}:
        raise ValueError(f"Invalid PoB XML root element: {root_tag}")
    build_el = root.find("./Build")
    class_name = str(build_el.get("className") or "") if build_el is not None else ""
    ascendancy = str(build_el.get("ascendClassName") or "") if build_el is not None else ""
    level = str(build_el.get("level") or "") if build_el is not None else ""
    main_socket_group = str(build_el.get("mainSocketGroup") or "") if build_el is not None else ""
    target_version = str(build_el.get("targetVersion") or "") if build_el is not None else ""
    display_class = ascendancy if ascendancy and ascendancy.lower() != "none" else class_name
    parts = [p for p in (display_class, f"Lv {level}" if level else "") if p]
    suggested_name = " · ".join(parts) if parts else "Imported PoB2 Build"
    meta = {
        "className": class_name,
        "ascendClassName": ascendancy,
        "level": level,
        "mainSocketGroup": main_socket_group,
        "targetVersion": target_version,
        "suggestedName": suggested_name,
    }
    return stripped.encode("utf-8"), meta


def _atomic_write_bytes(dest: Path, data: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".pob-import-", suffix=".tmp", dir=str(dest.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp_path, dest)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


class SidecarState:
    def __init__(self) -> None:
        self.engine: Engine | None = None
        self.pob_path: str = ""
        self.build_path: str = ""
        self.context: str = "MAP"
        self.item_set: str = ""
        self.tree_set: str = ""
        self.loadout: str = ""
        self.item_cache: ItemPipelineCache = ItemPipelineCache()

    def close_engine(self) -> None:
        if self.engine is not None:
            try:
                self.engine.shutdown()
            except Exception:
                logger.warning("Failed to shut down engine cleanly", exc_info=True)
            finally:
                self.engine = None
        self.build_path = ""
        self.item_cache.invalidate()

    def ensure_engine(self, pob_path: str | None = None) -> Engine:
        candidate = str(pob_path or self.pob_path or "").strip()
        if not candidate:
            detected = detect_common_pob_installation()
            if detected is None:
                raise PobPathInvalid(
                    "Path of Building 2 installation folder was not found. Select it in settings."
                )
            candidate = str(detected)
        resolved = str(Path(candidate).expanduser().resolve())
        if self.engine is not None and self.pob_path == resolved:
            return self.engine

        cfg = PobConfig(pob_path=Path(resolved))
        validate_pob_path(cfg)
        self.close_engine()
        engine = Engine(cfg, use_subprocess=False)
        engine.start()
        self.engine = engine
        self.pob_path = resolved
        return engine

    def _apply_presets(
        self,
        engine: Engine,
        *,
        loadout: str = "",
        item_set: str = "",
        tree_set: str = "",
    ) -> None:
        if loadout:
            engine.set_active_loadout(loadout)
        if item_set:
            engine.set_active_item_set(item_set_wire_value(item_set))
        if tree_set:
            engine.set_active_tree_set(str(tree_set))

    def _collect_presets(self, engine: Engine) -> dict[str, Any]:
        return {
            "item_sets": engine.list_item_sets(),
            "tree_sets": engine.list_tree_sets(),
            "loadouts": engine.list_loadouts(),
        }

    def load_build(
        self,
        *,
        pob_path: str | None = None,
        build_path: str,
        context: str = "MAP",
        item_set: str = "",
        tree_set: str = "",
        loadout: str = "",
    ) -> dict[str, Any]:
        if not str(build_path or "").strip():
            raise NoBuildLoaded("No PoB2 build file path was provided.")
        norm_ctx = _normalize_context(context)
        resolved_build = str(Path(build_path).expanduser().resolve())
        engine = self.ensure_engine(pob_path)
        prev_identity = (self.build_path, self.context, self.item_set, self.tree_set, self.loadout)

        build_info = engine.ensure_build_ready(resolved_build, context=norm_ctx)
        self._apply_presets(engine, loadout=loadout, item_set=item_set, tree_set=tree_set)
        if loadout or item_set or tree_set:
            build_info = engine.get_build_info()

        next_identity = (resolved_build, norm_ctx, str(item_set or ""), str(tree_set or ""), str(loadout or ""))
        if prev_identity != next_identity or engine.last_load_reloaded:
            self.item_cache.invalidate()

        self.build_path = resolved_build
        self.context = norm_ctx
        self.item_set = str(item_set or "")
        self.tree_set = str(tree_set or "")
        self.loadout = str(loadout or "")

        return {
            "build": build_info,
            "presets": self._collect_presets(engine),
            "context": self.context,
            "reloaded": engine.last_load_reloaded,
        }

    def set_preset(
        self,
        *,
        context: str | None = None,
        item_set: str | None = None,
        tree_set: str | None = None,
        loadout: str | None = None,
    ) -> dict[str, Any]:
        if self.engine is None or not self.build_path:
            raise NoBuildLoaded("Load a PoB2 build before changing presets.")
        next_ctx = _normalize_context(context if context is not None else self.context)
        next_item_set = self.item_set if item_set is None else str(item_set)
        next_tree_set = self.tree_set if tree_set is None else str(tree_set)
        next_loadout = self.loadout if loadout is None else str(loadout)
        return self.load_build(
            pob_path=self.pob_path,
            build_path=self.build_path,
            context=next_ctx,
            item_set=next_item_set,
            tree_set=next_tree_set,
            loadout=next_loadout,
        )


def _slot_display_label(pob_slot: str, product_slot: str, jewel_sockets: list[str]) -> str:
    if is_jewel_socket_pob_slot(pob_slot):
        if pob_slot not in jewel_sockets:
            jewel_sockets.append(pob_slot)
        return jewel_socket_display_label(jewel_sockets.index(pob_slot))
    return pob_slot or product_slot


def _build_slot_presentations(
    result: dict[str, Any],
    *,
    build_name: str,
    loadout_name: str,
    item_set_name: str,
    context: str,
    value_profile: str,
) -> list[dict[str, Any]]:
    comparisons = list(result.get("slot_comparisons") or [])
    recommended_slot = str((result.get("recommendation") or {}).get("pob_slot") or "")
    primary = result.get("primary_metric") or {}
    jewel_sockets: list[str] = []
    # Strip top-level build_comparison so each slot resolves its own recommendation block.
    base_result = {k: v for k, v in result.items() if k != "build_comparison"}
    slots: list[dict[str, Any]] = []
    for comp in comparisons:
        pob_slot = str(comp.get("pob_slot") or "")
        product_slot = str(comp.get("product_slot") or pob_slot)
        is_recommended = pob_slot == recommended_slot
        if is_recommended and isinstance(result.get("presentation"), dict):
            pres = result["presentation"]
        else:
            slot_decision = comp.get("decision")
            if slot_decision is None:
                slot_decision = build_decision_summary(
                    comp,
                    style=value_profile,
                    primary_metric=primary,
                    best_slot_label=pob_slot,
                ).to_dict()
            slot_payload = {
                **base_result,
                "recommendation": comp,
                "decision": slot_decision,
                "value": comp.get("value"),
                "damage_claim": comp.get("damage_claim")
                or (comp.get("evaluation_outcome") or {}).get("damage_claim")
                or {},
            }
            if comp.get("build_comparison") is not None:
                slot_payload["build_comparison"] = comp.get("build_comparison")
            pres = build_presentation(
                slot_payload,
                build_name=build_name,
                loadout_name=loadout_name,
                item_set_name=item_set_name,
                context=context,
                value_profile=value_profile,
                popup_density=PopupDensity.STANDARD.value,
            )
        slots.append(
            {
                "pob_slot": pob_slot,
                "product_slot": product_slot,
                "label": _slot_display_label(pob_slot, product_slot, jewel_sockets),
                "is_recommended": is_recommended,
                "presentation": pres,
            }
        )
    return slots


def _handle_ping(state: SidecarState, _params: dict[str, Any]) -> dict[str, Any]:
    return {
        "pong": True,
        "python": sys.version.split()[0],
        "exilelens_version": EXILELENS_VERSION,
        "frozen": bool(getattr(sys, "frozen", False)),
        "engine_running": state.engine is not None,
        "pob_path": state.pob_path,
        "build_path": state.build_path,
    }


def _handle_discover_pob(_state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    saved = str(params.get("saved_path") or "").strip()
    result = find_pob_installation(saved_path=saved)
    return {
        "selected": _serialize_candidate(result.selected),
        "candidates": [_serialize_candidate(c) for c in result.candidates],
        "ambiguous": [_serialize_candidate(c) for c in result.ambiguous],
    }


def _handle_validate_pob(_state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    raw_path = str(params.get("pob_path") or "").strip()
    if not raw_path:
        return {"valid": False, "code": "POB_PATH_INVALID", "message": "No PoB2 path provided."}
    try:
        resolved = Path(raw_path).expanduser().resolve()
        cfg = PobConfig(pob_path=resolved)
        info = validate_pob_path(cfg)
        ident = detect_pob_identity(resolved)
        return {
            "valid": True,
            "path": info["pob_path"],
            "version": info.get("version") or ident.version,
            "layout": info.get("layout") or ident.layout,
            "status": ident.status,
        }
    except EngineError as exc:
        return {"valid": False, "code": exc.code, "message": exc.message, "details": exc.details}
    except OSError as exc:
        return {"valid": False, "code": "POB_PATH_INVALID", "message": str(exc)}


def _handle_import_pob_code(_state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    raw_input = str(params.get("input") or "").strip()
    if not raw_input:
        raise ValueError("No PoB2 code, XML, or pobb.in link was provided.")

    if raw_input.lower().startswith(("http://", "https://")):
        source_kind = "pobbin"
        xml_text = _fetch_pobbin_xml(raw_input)
    elif raw_input.lstrip().startswith("<"):
        source_kind = "xml"
        xml_text = raw_input
    else:
        source_kind = "code"
        xml_text = _decode_pob_code(raw_input)

    xml_bytes, meta = _parse_and_extract_build_meta(xml_text)
    dest_raw = str(params.get("dest_path") or "").strip()
    result: dict[str, Any] = {
        "xml_path": "",
        "bytes": len(xml_bytes),
        "source_kind": source_kind,
        "meta": meta,
    }
    if dest_raw:
        dest = Path(dest_raw).expanduser().resolve()
        _atomic_write_bytes(dest, xml_bytes)
        result["xml_path"] = str(dest)
    else:
        result["xml"] = xml_bytes.decode("utf-8")
    return result


def _handle_load_build(state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    return state.load_build(
        pob_path=params.get("pob_path"),
        build_path=str(params.get("build_path") or ""),
        context=str(params.get("context") or state.context or "MAP"),
        item_set=str(params.get("item_set") or ""),
        tree_set=str(params.get("tree_set") or ""),
        loadout=str(params.get("loadout") or ""),
    )


def _handle_list_presets(state: SidecarState, _params: dict[str, Any]) -> dict[str, Any]:
    if state.engine is None or not state.build_path:
        raise NoBuildLoaded("Load a PoB2 build before listing presets.")
    presets = state._collect_presets(state.engine)
    return {**presets, "context": state.context}


def _handle_set_preset(state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    return state.set_preset(
        context=params.get("context"),
        item_set=params.get("item_set"),
        tree_set=params.get("tree_set"),
        loadout=params.get("loadout"),
    )


def _handle_evaluate_item(state: SidecarState, params: dict[str, Any]) -> dict[str, Any]:
    item_raw = str(params.get("item_raw") or "")
    build_path = str(params.get("build_path") or state.build_path or "").strip()
    if not build_path:
        raise NoBuildLoaded("No PoB2 build is configured or loaded.")

    pob_path = params.get("pob_path") or state.pob_path
    context = _normalize_context(params.get("context") or state.context or "MAP")
    item_set = str(params["item_set"]) if "item_set" in params and params["item_set"] is not None else state.item_set
    tree_set = str(params["tree_set"]) if "tree_set" in params and params["tree_set"] is not None else state.tree_set
    loadout = str(params["loadout"]) if "loadout" in params and params["loadout"] is not None else state.loadout
    value_profile = str(params.get("value_profile") or "BALANCED").upper()

    load_res = state.load_build(
        pob_path=pob_path,
        build_path=build_path,
        context=context,
        item_set=item_set,
        tree_set=tree_set,
        loadout=loadout,
    )
    assert state.engine is not None
    build_info = load_res.get("build") or {}

    result = evaluate_item(
        item_raw,
        state.engine,
        build_path=state.build_path,
        context=state.context,
        source=ItemInputSource.CLIPBOARD,
        cache=state.item_cache,
        value_profile=value_profile,
        loadout=state.loadout,
        item_set=state.item_set,
        item_check_pro={"popup_density": PopupDensity.STANDARD.value},
    )

    build_name = str(build_info.get("build_name") or build_info.get("name") or "")
    loadout_name = str(build_info.get("active_loadout") or state.loadout or "")
    item_set_name = str(build_info.get("active_item_set_name") or state.item_set or "")

    main_presentation = result.get("presentation")
    if not isinstance(main_presentation, dict):
        main_presentation = build_presentation(
            result,
            build_name=build_name,
            loadout_name=loadout_name,
            item_set_name=item_set_name,
            context=state.context,
            value_profile=value_profile,
            popup_density=PopupDensity.STANDARD.value,
        )

    rec_slot = str((result.get("recommendation") or {}).get("pob_slot") or "")
    slots = _build_slot_presentations(
        result,
        build_name=build_name,
        loadout_name=loadout_name,
        item_set_name=item_set_name,
        context=state.context,
        value_profile=value_profile,
    )

    return {
        "presentation": main_presentation,
        "recommended_slot": rec_slot,
        "slots": slots,
        "timings": result.get("timings") or {},
        "build": {
            "path": state.build_path,
            "context": state.context,
            "item_set": state.item_set,
            "tree_set": state.tree_set,
            "reloaded": bool(load_res.get("reloaded")),
        },
    }


def _handle_shutdown(state: SidecarState, _params: dict[str, Any]) -> dict[str, Any]:
    state.close_engine()
    return {"shutting_down": True}


_HANDLERS = {
    "ping": _handle_ping,
    "discover_pob": _handle_discover_pob,
    "validate_pob": _handle_validate_pob,
    "import_pob_code": _handle_import_pob_code,
    "load_build": _handle_load_build,
    "list_presets": _handle_list_presets,
    "set_preset": _handle_set_preset,
    "evaluate_item": _handle_evaluate_item,
    "trader_get_meta": handle_trader_get_meta,
    "trader_detect_slot": handle_trader_detect_slot,
    "trader_list_slot_mods": handle_trader_list_slot_mods,
    "trader_generate_query": handle_trader_generate_query,
    "trader_evaluate_results": handle_trader_evaluate_results,
    "trader_parse_url": handle_trader_parse_url,
    "shutdown": _handle_shutdown,
}


def _error_payload(exc: Exception) -> dict[str, Any]:
    if isinstance(exc, EngineError):
        return exc.to_dict()
    if isinstance(exc, (ValueError, ET.ParseError, zlib.error, urllib.error.URLError)):
        return {"code": "INVALID_INPUT", "message": str(exc)}
    return {"code": "SIDECAR_ERROR", "message": str(exc) or type(exc).__name__}


def run_server() -> int:
    global _PROTO_OUT
    _PROTO_OUT = _configure_stdio()
    state = SidecarState()
    try:
        for raw_line in sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            req_id: Any = None
            try:
                req = json.loads(line)
                if not isinstance(req, dict):
                    raise ValueError("Request must be a JSON object")
                req_id = req.get("id")
                method = str(req.get("method") or "").strip()
                params = req.get("params")
                if params is None:
                    params = {}
                if not isinstance(params, dict):
                    raise ValueError("'params' must be a JSON object")
                handler = _HANDLERS.get(method)
                if handler is None:
                    _write_json(
                        {
                            "id": req_id,
                            "ok": False,
                            "error": {"code": "UNKNOWN_METHOD", "message": f"Unknown method: {method}"},
                        }
                    )
                    continue
                result = handler(state, params)
                _write_json({"id": req_id, "ok": True, "result": result})
                if method == "shutdown":
                    break
            except Exception as exc:  # noqa: BLE001 - keep protocol boundary resilient
                logger.exception("Request failed id=%s", req_id)
                _write_json({"id": req_id, "ok": False, "error": _error_payload(exc)})
    finally:
        state.close_engine()
    return 0


if __name__ == "__main__":
    raise SystemExit(run_server())
