// Categorias e subcategorias das Finanças, e as regras por palavras-chave que as reconhecem nos
// extratos e faturas. Puro (sem Firebase nem DOM), para ser testado em Node.
//
// Uma categoria completa guarda-se como "categoria/subcategoria" (ex.: "contas/luz") nas regras
// aprendidas; nas despesas fica em dois campos: categoria e subcategoria.

export const CATEGORIAS = [
  { value: 'casa', label: 'Casa', icon: 'home', subs: [
    ['renda', 'Renda ou prestação'], ['condominio', 'Condomínio'], ['mobilia', 'Mobília e decoração'],
    ['obras', 'Obras e bricolage'], ['limpeza', 'Limpeza e lavandaria'], ['servicos', 'Serviços em casa'],
  ] },
  { value: 'supermercado', label: 'Supermercado', icon: 'cart', subs: [
    ['super', 'Supermercado'], ['talho', 'Talho e peixaria'], ['padaria', 'Padaria e mercearia'], ['online', 'Compras online'],
  ] },
  { value: 'restaurante', label: 'Restaurantes', icon: 'restaurant', subs: [
    ['restaurante', 'Restaurantes'], ['cafe', 'Cafés e pastelarias'], ['fastfood', 'Fast food'], ['entregas', 'Entregas ao domicílio'],
  ] },
  { value: 'contas', label: 'Contas da casa', icon: 'bolt', subs: [
    ['luz', 'Eletricidade'], ['gas', 'Gás'], ['agua', 'Água'], ['telecom', 'Internet e telemóvel'],
    ['seguros', 'Seguros'], ['impostos', 'Impostos e taxas'], ['banco', 'Comissões bancárias'],
  ] },
  { value: 'subscricoes', label: 'Subscrições', icon: 'repeat', subs: [
    ['video', 'Streaming de vídeo'], ['musica', 'Música e podcasts'], ['apps', 'Apps, cloud e IA'], ['jogos', 'Jogos online'],
  ] },
  { value: 'transportes', label: 'Transportes', icon: 'fuel', subs: [
    ['combustivel', 'Combustível'], ['eletrico', 'Carregamento elétrico'], ['portagens', 'Portagens'], ['estacionamento', 'Estacionamento'],
    ['publicos', 'Transportes públicos'], ['tvde', 'TVDE e táxi'], ['manutencao', 'Oficina e manutenção'],
  ] },
  { value: 'saude', label: 'Saúde', icon: 'pill', subs: [
    ['farmacia', 'Farmácia'], ['consultas', 'Consultas e hospital'], ['dentista', 'Dentista'], ['otica', 'Ótica'],
    ['analises', 'Análises e exames'], ['terapias', 'Terapias'],
  ] },
  { value: 'pessoal', label: 'Cuidado pessoal', icon: 'heart', subs: [
    ['cabeleireiro', 'Cabeleireiro e estética'], ['cosmetica', 'Perfumaria e cosmética'], ['ginasio', 'Ginásio e desporto'],
  ] },
  { value: 'lazer', label: 'Lazer', icon: 'play', subs: [
    ['espetaculos', 'Cinema e espetáculos'], ['saidas', 'Bares e saídas'], ['jogos', 'Jogos'], ['livros', 'Livros'],
    ['passeios', 'Passeios e atividades'], ['apostas', 'Apostas e lotaria'],
  ] },
  { value: 'compras', label: 'Compras', icon: 'bag', subs: [
    ['roupa', 'Roupa e calçado'], ['eletronica', 'Eletrónica'], ['online', 'Lojas online'], ['desporto', 'Desporto'],
    ['presentes', 'Presentes'], ['variedades', 'Bazar e variedades'],
  ] },
  { value: 'educacao', label: 'Educação', icon: 'book', subs: [
    ['escola', 'Escola e propinas'], ['creche', 'Creche e ATL'], ['cursos', 'Cursos e explicações'], ['material', 'Material escolar'],
  ] },
  { value: 'animais', label: 'Animais', icon: 'paw', subs: [
    ['veterinario', 'Veterinário'], ['comida', 'Comida e acessórios'],
  ] },
  { value: 'viagens', label: 'Viagens', icon: 'map', subs: [
    ['alojamento', 'Alojamento'], ['voos', 'Voos'], ['carro', 'Aluguer de carro'], ['atividades', 'Atividades e visitas'],
  ] },
  { value: 'outros', label: 'Outros', icon: 'coin', subs: [
    ['levantamentos', 'Levantamentos'], ['transferencias', 'Transferências e MB WAY'], ['outros', 'Outros'],
  ] },
].map((c) => ({ ...c, subs: c.subs.map(([value, label]) => ({ value, label })) }));

export const VALORES_CATEGORIA = CATEGORIAS.map((c) => c.value);

export const categoriaDe = (v) => CATEGORIAS.find((c) => c.value === v) || CATEGORIAS[CATEGORIAS.length - 1];
export const subDe = (cat, sub) => categoriaDe(cat).subs.find((s) => s.value === sub) || null;

/** "contas/luz" -> { categoria: 'contas', subcategoria: 'luz' }. Valores inválidos caem em "outros". */
export function separar(valor) {
  const [c, s] = String(valor || '').split('/');
  if (!VALORES_CATEGORIA.includes(c)) return { categoria: 'outros', subcategoria: '' };
  return { categoria: c, subcategoria: subDe(c, s) ? s : '' };
}
export const juntar = (categoria, subcategoria) => (subcategoria ? `${categoria}/${subcategoria}` : categoria || 'outros');

/** "Contas da casa › Eletricidade" */
export function rotulo(categoria, subcategoria) {
  const c = categoriaDe(categoria);
  const s = subDe(c.value, subcategoria);
  return s ? `${c.label} › ${s.label}` : c.label;
}

/** Opções para um <select> com <optgroup> por categoria: "Casa (geral)", "Renda ou prestação", … */
export function opcoesAgrupadas() {
  return CATEGORIAS.map((c) => ({
    group: c.label,
    options: [{ value: c.value, label: `${c.label} (geral)` }, ...c.subs.map((s) => ({ value: `${c.value}/${s.value}`, label: s.label }))],
  }));
}

// ---------------------------------------------------------------------------------------------
// Regras por palavras-chave. A ordem importa: a primeira que bate ganha
// (ex.: "Galp Energia" é luz antes de "Galp" ser combustível; "Amazon Prime" é subscrição antes de "Amazon" compras).
// O texto chega sem acentos e em minúsculas.

export const REGRAS = [
  // Animais primeiro: "Clínica Veterinária do Parque" não é saúde nem estacionamento
  ['animais', 'veterinario', /veterin|\bvet\b|clinica vet|hospital vet/],
  ['animais', 'comida', /zooplus|tiendanimal|pet ?shop|kiwoko|petlove|mundo animal|racao|\banimais\b|pet ?center/],
  // Subscrições
  ['subscricoes', 'video', /netflix|disney|hbo ?max|\bhbo\b|\bmax\.com|prime ?video|amazon prime|skyshowtime|filmin|tvcine|rtp play|\bopto\b|crunchyroll|dazn|sport ?tv|eleven sports|nos play|apple ?tv/],
  ['subscricoes', 'musica', /spotify|deezer|apple music|youtube ?music|tidal|audible|soundcloud/],
  ['subscricoes', 'jogos', /playstation plus|ps plus|xbox game pass|game ?pass|nintendo (switch )?online|ea play/],
  ['subscricoes', 'apps', /apple\.com|apple services|icloud|itunes|google one|google storage|google play|youtube ?premium|chatgpt|openai|anthropic|claude\.ai|microsoft 365|office 365|microsoft\*|adobe|canva|dropbox|patreon|duolingo|strava|kindle unlimited|tinder|bumble|linkedin premium|notion|1password|nordvpn|expressvpn/],
  // Contas da casa
  ['contas', 'luz', /\bedp\b|e-redes|endesa|goldenergy|iberdrola|galp energia|galp power|su eletricidade|plenitude|luzboa|coopernico|muon|ylce|eletricidade/],
  ['contas', 'gas', /repsol gas|\bgas natural|lisboagas|portgas|\bgas\b|butano|propano/],
  ['contas', 'agua', /\bsmas\b|aguas d|aguas do|indaqua|epal|\bagere\b|be water|servicos municipalizados/],
  ['contas', 'telecom', /\bmeo\b|altice|nos comunica|\bnos\b(?! ?lusomundo| ?cinemas)|vodafone|\bdigi\b|nowo|\buzo\b|\bwoo\b|lycamobile/],
  ['contas', 'seguros', /seguro|fidelidade|ageas|tranquilidade|allianz|generali|liberty|ok ?teleseguros|logo seguros|zurich|mapfre|caravela|una seguros|medis|multicare|advancecare|medicare/],
  ['contas', 'impostos', /imposto|\biuc\b|\bimi\b|autoridade tributaria|portal das financas|\bfinancas\b|seg(uranca)? social|\bdua\b|\bcoima|camara municipal|junta de freguesia/],
  ['contas', 'banco', /comiss|manutencao de conta|despesas de manutencao|imposto do selo|imp\.? ?selo|\bis s\/? ?comiss|anuidade|juros devedores/],
  // Casa
  ['casa', 'renda', /\brenda\b|prestacao|credito habit|habitacao|emprestimo/],
  ['casa', 'condominio', /condominio/],
  ['casa', 'mobilia', /ikea|jysk|conforama|moviflor|zara home|loja do gato preto|gato preto|homeone|\bkasa\b|maisons du monde|\barea\b|hm home|h&m home/],
  ['casa', 'obras', /leroy|bricomarche|maxmat|\baki\b|bricodepot|brico depot|\bobi\b|wurth|drogaria|tintas|\bcin\b/],
  ['casa', 'limpeza', /lavandaria|engomadoria|limpeza|5 a sec|lavatudo|wash ?station|lavanderia/],
  ['casa', 'servicos', /canalizador|eletricista|jardin|mudancas|desentup|reparac/],
  // Supermercado
  ['supermercado', 'online', /continente online|continente\.pt|auchan online|pingo doce online|mercadao|glovo market|el corte ingles super online/],
  ['supermercado', 'talho', /talho|peixaria|charcutaria/],
  ['supermercado', 'padaria', /padaria|mercearia|frutaria|celeiro|go natural|minimercado/],
  ['supermercado', 'super', /continente|pingo doce|\bpd\b|lidl|auchan|jumbo|intermarch|mercadona|minipre|aldi|froiz|leclerc|meu super|amanhecer|coviran|\bspar\b|supermerc|hipermerc|makro|recheio|apolonia|bairro supermercado/],
  // Restaurantes
  ['restaurante', 'entregas', /uber ?\*? ?eats|ubereats|glovo|bolt food|just eat|takeaway\.com/],
  ['restaurante', 'fastfood', /mcdonald|mc donald|burger|\bkfc\b|telepizza|domino|pizza hut|subway|\bh3\b|vitaminas|kebab|taco bell|five guys|nando|pans ?& ?company|wok to walk|tgtg|too good/],
  ['restaurante', 'cafe', /\bcafe\b|my break|delta ca\b|cafetaria|cafeteria|pastelaria|confeitaria|starbucks|delta q|nicola|gelataria|padaria portuguesa|costa coffee|tim hortons/],
  ['restaurante', 'restaurante', /restaur|snack|tasca|churrasq|marisq|sushi|taberna|cervejaria|ramen|tapas|honest greens|o kilo|cantina|pizzaria|trattoria|grill|steakhouse|brasserie|comidas/],
  // Transportes
  ['transportes', 'eletrico', /mobi\.?e|miio|ionity|supercharg|powerdot|electra|carregamento (ve|eletric|de veiculo)/],
  ['transportes', 'portagens', /via verde|portagem|brisa|ascendi|autoestradas|a22/],
  ['transportes', 'estacionamento', /estacion|parque|parking|\bemel\b|\bsaba\b|empark|telpark|epark/],
  ['transportes', 'publicos', /cp comboios|comboios de portugal|\bcp\b lisboa|metro|carris|\bstcp\b|fertagus|transtejo|navegante|andante|flixbus|rede expressos|\bvimeca|\btst\b|\bmts\b/],
  ['transportes', 'tvde', /uber|bolt|cabify|free ?now|\btaxi\b|\btaxis\b/],
  ['transportes', 'manutencao', /oficina|pneu|norauto|midas|carglass|feu vert|inspecao|lavagem|elephant wash|bosch car|euromaster|auto ?pecas/],
  ['transportes', 'combustivel', /galp|\bbp\b|repsol|\bprio\b|cepsa|moeve|\bshell\b|esso|alves bandeira|intermarche combust|combustive|gasolin|e\.leclerc combust/],
  // Saúde
  ['saude', 'farmacia', /farmac|parafarm|wells/],
  ['saude', 'dentista', /dentist|dental|ortodont|implant/],
  ['saude', 'otica', /otica|oculista|multiopticas|optivisao|alain afflelou|instituto optico|opticalia|visionlab/],
  ['saude', 'analises', /analises|laboratorio|germano de sousa|unilabs|synlab|joaquim chaves|imagiologia|affidea/],
  ['saude', 'terapias', /fisioterap|psicolog|nutricion|osteopat|terapia/],
  ['saude', 'consultas', /clinica(?! vet)|hospital(?! vet)|\bcuf\b|lusiadas|luz saude|trofa saude|medic|consulta|\bsns\b|centro de saude/],
  // Cuidado pessoal
  ['pessoal', 'cabeleireiro', /cabeleireir|barbear|barber|estetica|manicure|unhas|\bspa\b|massag|depila|beleza/],
  ['pessoal', 'cosmetica', /sephora|douglas|perfumes|perfumaria|kiko|rituals|the body shop|primor|notino/],
  ['pessoal', 'ginasio', /ginasio|fitness|holmes place|solinca|vivagym|basic ?fit|go fit|crossfit|pilates|yoga|padel|clube de tenis/],
  // Educação
  ['educacao', 'creche', /creche|infantario|jardim de infancia|\batl\b/],
  ['educacao', 'escola', /escola|colegio|universidade|faculdade|propina|instituto superior|politecnico/],
  ['educacao', 'cursos', /explicac|centro de estudo|\bcursos?\b|udemy|coursera|formacao|academia de/],
  ['educacao', 'material', /papelaria|livros escolares|porto editora|\bleya\b|manuais|office center/],
  // Lazer
  ['lazer', 'apostas', /euromilh|jogos santa casa|santa casa|placard|betano|bwin|betclic|solverde|casino|lotaria|totoloto/],
  ['lazer', 'espetaculos', /cinema|cinemas|lusomundo|cineplace|ticketline|blueticket|bilheteira|teatro|concerto|festival|coliseu|altice arena/],
  ['lazer', 'jogos', /playstation|xbox|steam|nintendo|epic games|riot|game ?stop|instant gaming/],
  ['lazer', 'livros', /livraria|bertrand|wook|almedina|fnac livr/],
  ['lazer', 'passeios', /odisseias|museu|zoo|oceanario|aquario|parque aquatico|karting|paintball|escape room|bowling|parque tematico|monumento/],
  ['lazer', 'saidas', /\bbar\b|discoteca|\bpub\b|lounge|\bclub\b|cocktail/],
  // Viagens
  ['viagens', 'voos', /ryanair|\btap\b|tap air|flytap|easyjet|vueling|iberia|wizz|transavia|lufthansa|air france|klm|binter|azores airlines|sata/],
  ['viagens', 'alojamento', /hotel|hostel|booking|airbnb|pousada|alojamento|trivago|hostelworld|vrbo|resort|\binn\b/],
  ['viagens', 'carro', /hertz|europcar|sixt|\bavis\b|goldcar|rentacar|rent a car|centauro/],
  ['viagens', 'atividades', /getyourguide|civitatis|tiqets|viator|expedia|rumbo|edreams|duty free|aeroporto/],
  // Compras
  ['compras', 'eletronica', /worten|radio popular|mediamarkt|media markt|fnac|apple store|pccomponentes|chip7|globaldata|staples|darty|phone house/],
  ['compras', 'desporto', /decathlon|sport zone|jd sports|foot locker|nike|adidas|sprinter/],
  ['compras', 'roupa', /zara|primark|h&m|\bh ?& ?m\b|pull|bershka|stradivarius|mango|lefties|massimo dutti|oysho|uniqlo|c&a|cortefiel|springfield|sfera|salsa|tiffosi|lanidor|seaside|parfois|pandora|claire|guess|levi|calzedonia|intimissimi|women'?secret|tezenis|deichmann|aldo|sapataria|vinted/],
  ['compras', 'online', /amazon|aliexpress|temu|shein|ebay|olx|zalando|wish\.com|etsy|paypal/],
  ['compras', 'variedades', /\bnormal\b|tiger|action|hema|bazar|loja chinesa|el corte ingles|\bdollar/],
  ['compras', 'presentes', /florista|flores|presente|perfumes e companhia/],
];

const RE_LEVANTAMENTO = /\blev(antamento)?\b|\batm\b|cash withdrawal/;
const RE_TRANSF = /\btrf\b|transf(erencia)?|mb ?way|\bsepa\b/;

/** { categoria, subcategoria } pelas palavras-chave (texto do extrato ou nome da loja). */
export function classificar(texto) {
  const t = ` ${String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()} `;
  const r = REGRAS.find(([, , re]) => re.test(t));
  if (r) return { categoria: r[0], subcategoria: r[1] };
  if (RE_LEVANTAMENTO.test(t)) return { categoria: 'outros', subcategoria: 'levantamentos' };
  if (RE_TRANSF.test(t)) return { categoria: 'outros', subcategoria: 'transferencias' };
  return { categoria: 'outros', subcategoria: '' };
}

/** Descrição para o prompt da IA: "casa (renda, condominio, …), contas (…)". */
export function descreverParaIa() {
  return CATEGORIAS.map((c) => `${c.value}: ${c.subs.map((s) => `${s.value} (${s.label})`).join(', ')}`).join('\n');
}

// ---------------------------------------------------------------------------------------------
// Entradas de dinheiro (rendimentos). Guardam-se à parte das despesas, em "entradas".

export const CATEGORIAS_ENTRADA = [
  { value: 'salario', label: 'Salário', icon: 'wallet', re: /salario|vencimento|ordenado|remuneracao|honorarios|salary|payroll|processamento/ },
  { value: 'subsidios', label: 'Subsídios e pensões', icon: 'shield', re: /subsidio|pensao|abono|seg(uranca)? social|\biefp\b|bolsa/ },
  { value: 'reembolsos', label: 'Reembolsos e devoluções', icon: 'repeat', re: /reembolso|devolucao|estorno|anulacao|refund|cashback|\birs\b|autoridade tributaria/ },
  { value: 'investimentos', label: 'Juros e dividendos', icon: 'trendUp', re: /juro|dividendo|interest|rendimento|cupao|resgate/ },
  { value: 'vendas', label: 'Vendas', icon: 'bag', re: /vinted|\bolx\b|ebay|venda|custojusto|wallapop/ },
  { value: 'transferencias', label: 'Transferências recebidas', icon: 'users', re: /trf|transf|mb ?way|from\b|sepa|deposito|top.?up|carregamento/ },
  { value: 'outros', label: 'Outras entradas', icon: 'coin', re: null },
];
export const categoriaEntradaDe = (v) => CATEGORIAS_ENTRADA.find((c) => c.value === v) || CATEGORIAS_ENTRADA[CATEGORIAS_ENTRADA.length - 1];

export function classificarEntrada(texto) {
  const t = ` ${String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()} `;
  return CATEGORIAS_ENTRADA.find((c) => c.re && c.re.test(t))?.value || 'outros';
}
