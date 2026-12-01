/**
 * Gera public/data/passivas-pt.json: nome e texto em português das passivas notáveis e keystones (e das de
 * ascendência), a partir das listas /pt/Notable e /pt/Keystone do poe2db.tw. A chave é o nome em inglês
 * normalizado (só letras e números, minúsculas), que é como a árvore do PoB as chama.
 * Duas requisições, com pausa. Crédito no NOTICE.md.
 *
 * Uso: node scripts/import-poe2db-passivas.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'https://poe2db.tw/pt/';
const UA = { 'User-Agent': 'guia-do-exilado-data-import (open source, github.com/zahduk/guia-do-exilado)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const decode = (s) =>
  s
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
const texto = (html) => decode(html.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
export const chave = (nome) => nome.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

async function get(pagina) {
  const res = await fetch(BASE + pagina, { headers: UA });
  if (!res.ok) throw new Error(`${pagina}: HTTP ${res.status}`);
  return res.text();
}

const passivas = {};
for (const pagina of ['Notable', 'Keystone']) {
  const html = await get(pagina);
  // Cada passiva é um cartão que começa em <div class="col">.
  for (const cartao of html.split('<div class="col">').slice(1)) {
    const nome = cartao.match(/<a class="PassiveSkills"[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/);
    if (!nome) continue;
    const ingles = decodeURIComponent(nome[1]).replace(/_/g, ' ');
    const linhas = [...cartao.matchAll(/<div class="(?:implicitMod|explicitMod)">([\s\S]*?)<\/div>/g)].map((m) => texto(m[1])).filter(Boolean);
    const k = chave(ingles);
    if (!passivas[k]) passivas[k] = { nome: decode(nome[2]).trim(), linhas };
  }
  await sleep(1500);
}

const destino = path.join(import.meta.dirname, '..', 'public', 'data', 'passivas-pt.json');
fs.writeFileSync(destino, JSON.stringify(passivas));
console.log(`${Object.keys(passivas).length} passivas em português -> ${destino}`);
