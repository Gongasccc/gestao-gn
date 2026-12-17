import { atualizarCotacoes, precosNosDias } from '../js/modules/investimentos/precos.js';
const r = await atualizarCotacoes([{ id: 'a', nome: 'S&P', tipo: 'etf', simbolo: 'IE00B5BMR087', desde: '2026-10-02' }, { id: 'b', nome: 'VWCE', tipo: 'etf', simbolo: 'IE00BK5BQT80' }, { id: 'c', nome: 'EDP', tipo: 'acoes', simbolo: 'PTEDP0AM0009' }]);
for (const u of r.atualizacoes) { const { serieLs, ...c } = u.campos; console.log(u.id, JSON.stringify(c), serieLs?.length, JSON.stringify(serieLs?.slice(0, 2))); }
console.log('erros', r.erros);
console.log(JSON.stringify(await precosNosDias({ tipo: 'etf', simbolo: 'IE00B5BMR087' }, ['2026-10-02', '2026-11-02', '2026-12-02'])));
