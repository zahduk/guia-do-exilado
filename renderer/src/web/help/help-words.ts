// Words players type that are in no title or text, in both languages: the interface may be in one and the player think in the other.
export const SCREEN_WORDS: Readonly<Record<string, string>> = {
  '/templo': 'templo atziri architect smithy smithies layout',
  '/upgrader': 'comparador comparar compare comparator',
  '/servicos?tab=services': 'serviços services boost carry mercado market vouch',
  '/filtro': 'filtro de loot loot filter',
  '/economia': 'cotações rates flip gamble conversor converter ritual omen presságio',
  '/patrimonio': 'stash tracker baú patrimônio profit lucro',
  '/meu-personagem': 'pob path of building character importar personagem import',
  '/ferramentas?tab=anoints': 'instill imbuir emoção emoções emotion emotions anoint unção',
  '/ferramentas?tab=craft': 'simulador simulator crafting',
};

export const KEY_WORDS: Readonly<Record<string, string>> = {
  whiteboard: 'lousa whiteboard desenhar draw',
  priceCheck: 'preço valor do item price value of item',
  pobCompare: 'comparador comparar compare comparator',
};

export const KEYS_PAGE_WORDS = 'trocar mudar alterar configurar escolher tecla teclas atalho change set key keys hotkey hotkeys shortcut rebind';

export const TOPIC_WORDS: Readonly<Record<string, string>> = {
  configuracoes: 'letra fonte tamanho do texto zoom idioma língua atualizar atualização font text size language update',
  filtro: 'filtro de loot filter neversink',
  mapas: 'pedra-guia pedras-guia waystone tábua tablet',
  guias: 'importar build import maxroll mobalytics',
  preco: 'preço valor do item price value of item',
  upgrader: 'melhorar equipamento upgrade gear',
  servicos: 'boost carry contratar vender comprar hire',
  classes: 'respec refund resetar árvore passiva passive tree',
  defences: 'resistência caos chaos resistance',
  flasks: 'flask frasco poção potion charm patuá',
};

export const FLOW_WORDS: Readonly<Record<string, string>> = {
  freeze: 'travou travando trava piscando lag lento fps crash freeze freezing froze stutter',
  overlay: 'overlay painel sumiu não aparece not showing',
  price: 'preço errado wrong price',
  windows: 'smartscreen antivírus antivirus defender instalar install',
};

// Left out when a query is read word by word.
export const JOINING_WORDS: ReadonlySet<string> = new Set(
  'a as o os e em um uma uns umas da de do das dos na no nas nos ao com sem para pra por que qual como onde quando eu meu minha meus minhas nao se the of an to in on for with and is are my i how do does what where when not no it want can quero posso consigo faco alguem tem'.split(' '),
);
