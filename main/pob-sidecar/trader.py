"""Python glue exposing PoB2 Trader Lua bridge (trader_bridge.lua) via bridge_server.py."""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any

from exilelens.errors import EngineError, NoBuildLoaded, raise_from_payload
from exilelens.pob.lua_host import _use_pob_src_cwd

ANON_MAX_WEIGHT_FILTERS = 12
MIN_FALLBACK_FILTERS = 6
MIN_ABS_WEIGHT = 1e-4
MIN_MEAN_STAT_DIFF = 0.01


def _pick_count_sort(filters: list[dict[str, Any]]) -> dict[str, str]:
    top_id = ""
    for entry in filters:
        fid = str(entry.get("id") or "")
        if fid.startswith("explicit."):
            top_id = fid
            break
    if not top_id and filters:
        top_id = str(filters[0].get("id") or "")
    return {f"stat.{top_id}": "desc"} if top_id else {"price": "asc"}


def is_complexity_error(status: int | None, message: str) -> bool:
    """Return True when the GGG Trade API rejected a query as too complex."""
    if status != 400:
        return False
    lowered = str(message or "").lower()
    return any(tok in lowered for tok in ("too complex", "complexity", "exceeds", "too many"))


def halve_query_filters(
    post_body: dict[str, Any],
    min_filters: int = MIN_FALLBACK_FILTERS,
) -> dict[str, Any] | None:
    """Halve the primary stat group's filters down to ``min_filters`` on complexity retry."""
    if not isinstance(post_body, dict):
        return None
    query = post_body.get("query")
    if not isinstance(query, dict):
        return None
    stats = query.get("stats")
    if not isinstance(stats, list) or not stats or not isinstance(stats[0], dict):
        return None

    g0 = stats[0]
    g0_type = str(g0.get("type") or "")
    filters = g0.get("filters")
    if g0_type not in ("weight", "count") or not isinstance(filters, list):
        return None
    prev_count = len(filters)
    if prev_count <= min_filters:
        return None

    next_body = copy.deepcopy(post_body)
    next_query = next_body["query"]
    next_stats = next_query["stats"]
    next_g0 = next_stats[0]
    next_count = max(min_filters, prev_count // 2)
    next_filters = next_g0["filters"][:next_count]
    next_g0["filters"] = next_filters

    val = next_g0.get("value")
    if isinstance(val, dict) and isinstance(val.get("min"), (int, float)):
        cur_min = float(val["min"])
        if g0_type == "weight" and cur_min > 0:
            next_g0["value"] = {**val, "min": cur_min * (next_count / prev_count)}
        elif g0_type == "count" and cur_min > next_count:
            next_g0["value"] = {**val, "min": next_count}

    next_query["stats"] = [next_g0] + [
        grp
        for grp in next_stats[1:]
        if isinstance(grp, dict) and isinstance(grp.get("filters"), list) and len(grp["filters"]) > 0
    ]

    sort = next_body.get("sort")
    if isinstance(sort, dict):
        kept_ids = {str(f.get("id") or "") for f in next_filters}
        for key in list(sort.keys()):
            if isinstance(key, str) and key.startswith("stat.") and key[5:] not in kept_ids:
                next_body["sort"] = _pick_count_sort(next_filters)
                break

    return next_body


def _normalize_anonymous_query(
    result: dict[str, Any],
    max_filters: int = ANON_MAX_WEIGHT_FILTERS,
) -> dict[str, Any]:
    """Ensure non-weapon anonymous queries stay within GGG public complexity limits."""
    if not isinstance(result, dict) or result.get("is_weapon"):
        return result

    anon_body = result.get("anonymous_post_body")
    if not isinstance(anon_body, dict):
        return result
    anon_query = anon_body.get("query")
    if not isinstance(anon_query, dict):
        return result

    existing_stats = anon_query.get("stats") if isinstance(anon_query.get("stats"), list) else []
    and_filters: list[dict[str, Any]] = []
    not_filters: list[dict[str, Any]] = []
    fallback_group_filters: list[dict[str, Any]] = []
    for grp in existing_stats:
        if not isinstance(grp, dict):
            continue
        g_type = grp.get("type")
        g_filters = grp.get("filters") if isinstance(grp.get("filters"), list) else []
        if g_type == "and" and g_filters:
            and_filters = g_filters
        elif g_type == "not" and g_filters:
            not_filters = g_filters
        elif g_type in ("weight", "count") and not fallback_group_filters:
            fallback_group_filters = g_filters

    mod_weights = result.get("mod_weights") if isinstance(result.get("mod_weights"), list) else []
    ranked: list[tuple[float, float, str]] = []
    for entry in mod_weights:
        if not isinstance(entry, dict):
            continue
        mid = str(entry.get("id") or "").strip()
        weight = abs(float(entry.get("weight") or 0.0))
        mean_diff = float(entry.get("mean_stat_diff") or 0.0)
        if mid and weight > MIN_ABS_WEIGHT and mean_diff > MIN_MEAN_STAT_DIFF:
            ranked.append((abs(mean_diff), weight, mid))

    if ranked:
        ranked.sort(key=lambda item: (item[0], item[1]), reverse=True)
    else:
        for entry in fallback_group_filters:
            if not isinstance(entry, dict):
                continue
            mid = str(entry.get("id") or "").strip()
            val = entry.get("value") if isinstance(entry.get("value"), dict) else {}
            raw_w = val.get("weight")
            weight = abs(float(raw_w)) if isinstance(raw_w, (int, float)) else 1.0
            if mid and weight > MIN_ABS_WEIGHT:
                ranked.append((weight, weight, mid))
        ranked.sort(key=lambda item: item[0], reverse=True)

    limit = max(1, min(max_filters, max_filters - len(and_filters) - len(not_filters)))
    selected_ids: list[str] = []
    seen: set[str] = set()
    for _, _, mid in ranked:
        if len(selected_ids) >= limit:
            break
        if mid not in seen:
            seen.add(mid)
            selected_ids.append(mid)

    if not selected_ids:
        return result

    count_filters = [{"id": mid} for mid in selected_ids]
    cat_q = str(result.get("category_query") or "")
    is_jewel = cat_q.startswith("jewel")
    min_match = max(1, min(2 if is_jewel else 3, len(count_filters)))

    new_stats: list[dict[str, Any]] = [
        {"type": "count", "value": {"min": min_match}, "filters": count_filters},
    ]
    if and_filters:
        new_stats.append({"type": "and", "filters": and_filters})
    if not_filters:
        new_stats.append({"type": "not", "filters": not_filters})

    anon_query["stats"] = new_stats
    anon_body["sort"] = _pick_count_sort(count_filters)
    result["anon_filter_count"] = len(count_filters)

    selected_set = set(selected_ids)
    for entry in mod_weights:
        if isinstance(entry, dict):
            entry["included_in_anon"] = str(entry.get("id") or "").strip() in selected_set

    return result


def _trader_lua_path() -> Path:
    if getattr(sys, "frozen", False):
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            cand = Path(meipass) / "trader_bridge.lua"
            if cand.is_file():
                return cand
        exe_dir = Path(sys.executable).resolve().parent
        for cand in (exe_dir / "trader_bridge.lua", exe_dir / "_internal" / "trader_bridge.lua"):
            if cand.is_file():
                return cand
    return Path(__file__).resolve().parent / "trader_bridge.lua"


def _ensure_trader_lua_loaded(state: Any) -> Any:
    if state.engine is None or not state.build_path:
        raise NoBuildLoaded("Load a PoB2 build before using the Trade upgrade finder.")
    session = getattr(state.engine, "_session", None)
    host = getattr(session, "host", None)
    if host is None or not getattr(host, "state", None):
        raise EngineError("ENGINE_UNAVAILABLE", "LuaHost is not active in the current sidecar session.")

    # Drain any deferred ExileLens restore transaction before reading or simulating.
    state.engine.get_build_info()

    if not getattr(host, "_gde_trader_loaded", False):
        lua_path = _trader_lua_path()
        if not lua_path.is_file():
            raise EngineError("TRADER_LUA_MISSING", f"trader_bridge.lua not found at {lua_path}")
        with _use_pob_src_cwd(host.config.program_path):
            host._check(
                host.lua.luaL_loadfile(host.state, lua_path.as_posix().encode("utf-8")),
                "load trader_bridge.lua",
            )
            host._check(host.lua.lua_pcall(host.state, 0, host.LUA_MULTRET, 0), "run trader_bridge.lua")
        setattr(host, "_gde_trader_loaded", True)
    return host


def _dispatch_trader(state: Any, method: str, params: dict[str, Any]) -> dict[str, Any]:
    host = _ensure_trader_lua_loaded(state)
    payload = json.dumps({"method": method, "params": params}, ensure_ascii=False, separators=(",", ":"))
    with _use_pob_src_cwd(host.config.program_path):
        host.lua.lua_getfield(host.state, host.LUA_GLOBALSINDEX, b"gde_trader_dispatch")
        host.lua.lua_pushstring(host.state, payload.encode("utf-8"))
        host._check(host.lua.lua_pcall(host.state, 1, 1, 0), f"trader:{method}")
        msg = host.lua.lua_tolstring(host.state, -1, None)
        host.lua.lua_settop(host.state, 0)
    if not msg:
        raise EngineError("TRADER_LUA_EMPTY", f"Empty response from trader_bridge.lua for '{method}'")
    reply = json.loads(msg.decode("utf-8", "replace"))
    if not reply.get("ok"):
        raise_from_payload(reply.get("error") or {"code": "TRADER_LUA_ERROR", "message": "Trader Lua call failed"})
    return dict(reply.get("result") or {})


def _ensure_build_from_params(state: Any, params: dict[str, Any]) -> None:
    build_path = str(params.get("build_path") or "").strip()
    if not build_path:
        if state.engine is None or not state.build_path:
            raise NoBuildLoaded("No PoB2 build is configured or loaded.")
        return
    pob_path = params.get("pob_path") or state.pob_path
    context = str(params.get("context") or state.context or "MAP").strip().upper()
    item_set = str(params["item_set"]) if "item_set" in params and params["item_set"] is not None else state.item_set
    tree_set = str(params["tree_set"]) if "tree_set" in params and params["tree_set"] is not None else state.tree_set
    loadout = str(params["loadout"]) if "loadout" in params and params["loadout"] is not None else state.loadout
    state.load_build(
        pob_path=pob_path,
        build_path=build_path,
        context=context,
        item_set=item_set,
        tree_set=tree_set,
        loadout=loadout,
    )


def handle_trader_get_meta(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _dispatch_trader(state, "get_meta", params)


def handle_trader_detect_slot(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _dispatch_trader(state, "detect_slot_for_item", params)


def handle_trader_list_slot_mods(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _dispatch_trader(state, "list_slot_mods", params)


def handle_trader_generate_query(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _normalize_anonymous_query(_dispatch_trader(state, "generate_query", params))


def handle_trader_evaluate_results(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _dispatch_trader(state, "evaluate_results", params)


def handle_trader_parse_url(state: Any, params: dict[str, Any]) -> dict[str, Any]:
    _ensure_build_from_params(state, params)
    return _dispatch_trader(state, "parse_url", params)
