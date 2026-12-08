const fmtInteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fmtDecimal1 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const fmtDecimal2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const fmtMoeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});

export function formatarNumero(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return fmtInteiro.format(Math.round(v));
}

export function formatarCompacto(v: number): string {
  if (v >= 1_000_000) return `${fmtDecimal2.format(v / 1_000_000)} mi`;
  if (v >= 10_000) return `${fmtDecimal1.format(v / 1_000)} mil`;
  return fmtInteiro.format(Math.round(v));
}

export function formatarPct(v: number | null | undefined, casas: 1 | 2 = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${casas === 2 ? fmtDecimal2.format(v) : fmtDecimal1.format(v)}%`;
}

export function formatarPp(v: number | null | undefined, comSinal = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const sinal = comSinal && v > 0 ? '+' : '';
  return `${sinal}${fmtDecimal1.format(v)} p.p.`;
}

export function formatarMoeda(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return fmtMoeda.format(v);
}

export function pluralizar(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural;
}

/** Mistura uma cor hex com papel claro (#F4F5F3) conforme a intensidade (0..1). */
export function misturarComPapel(hex: string, intensidade: number): string {
  const t = Math.max(0.18, Math.min(1, intensidade));
  const limpo = hex.replace('#', '');
  const r = parseInt(limpo.slice(0, 2), 16);
  const g = parseInt(limpo.slice(2, 4), 16);
  const b = parseInt(limpo.slice(4, 6), 16);
  const pr = 244;
  const pg = 245;
  const pb = 243;
  const mr = Math.round(pr + (r - pr) * t);
  const mg = Math.round(pg + (g - pg) * t);
  const mb = Math.round(pb + (b - pb) * t);
  return `rgb(${mr}, ${mg}, ${mb})`;
}

/** Cor do coroplético por vencedor e margem de vitória (0 a 50+ p.p.). */
export function corPorMargem(corBase: string, margemPp: number): string {
  // Degraus perceptuais para leitura rápida: <5pp muito claro, 50+pp saturado
  const intensidade = 0.25 + Math.min(Math.max(margemPp, 0), 50) / 50 * 0.75;
  return misturarComPapel(corBase, intensidade);
}

/** Escala sequencial de cor para concentração de um único candidato (0%..maxPct). */
export function corPorConcentracao(corBase: string, pct: number, maxPct: number): string {
  const topo = Math.max(maxPct, 10);
  const t = 0.12 + Math.min(Math.max(pct, 0) / topo, 1) * 0.88;
  return misturarComPapel(corBase, t);
}

/** Escala divergente de swing 1º -> 2º turno (azul Flávio <-> neutro <-> carmim Lula). */
export function corPorSwing(swingLiquidoPp: number): string {
  // Positivo = Lula ganhou mais espaço relativo; negativo = Flávio ganhou mais espaço relativo
  const norm = Math.min(Math.abs(swingLiquidoPp) / 14, 1);
  if (norm < 0.06) return '#E2E6E4';
  if (swingLiquidoPp > 0) {
    return misturarComPapel('#C62828', 0.22 + norm * 0.78);
  }
  return misturarComPapel('#1B4F9C', 0.22 + norm * 0.78);
}

/** Escala sequencial sóbria para Abstenção ou Brancos e Nulos. */
export function corSequencialNeutra(pct: number, minPct: number, maxPct: number, corForte: string): string {
  const span = Math.max(maxPct - minPct, 1);
  const norm = Math.max(0, Math.min(1, (pct - minPct) / span));
  return misturarComPapel(corForte, 0.16 + norm * 0.84);
}

/** Correlação linear de Pearson entre duas séries numéricas. */
export function calcularPearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom === 0 ? null : num / denom;
}
