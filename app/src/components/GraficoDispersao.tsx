import { useEffect, useMemo, useRef, useState } from 'react';
import type { CandidatoMeta, CargoDados, MetricaMapa, MunicipioMeta } from '../types/dados';
import {
  calcularPearson,
  formatarCompacto,
  formatarMoeda,
  formatarPct,
  formatarPp,
} from '../utils/formatacao';

interface GraficoDispersaoProps {
  municipiosMeta: Record<string, MunicipioMeta>;
  cargoDados: CargoDados;
  turno: 1 | 2;
  metrica: MetricaMapa;
  candidatoAlvo: CandidatoMeta;
  municipioSelecionado: string | null;
  onHoverMunicipio: (codIbge: string | null) => void;
  onSelecionarMunicipio: (codIbge: string) => void;
}

type EixoXTipo = 'pib_per_capita' | 'populacao_2022';

export function GraficoDispersao({
  municipiosMeta,
  cargoDados,
  turno,
  metrica,
  candidatoAlvo,
  municipioSelecionado,
  onHoverMunicipio,
  onSelecionarMunicipio,
}: GraficoDispersaoProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [largura, setLargura] = useState(400);
  const [eixoX, setEixoX] = useState<EixoXTipo>('pib_per_capita');
  const [pontoAtivo, setPontoAtivo] = useState<string | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 400);
      if (w > 120) setLargura(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const altura = 225;
  const pad = { top: 14, right: 16, bottom: 32, left: 42 };

  const { pontos, xMin, xMax, yMin, yMax, mediaY, pearson, rotuloY } = useMemo(() => {
    const dadosTurno = cargoDados.municipios[String(turno)] ?? {};
    const lista: Array<{
      ibge: string;
      nome: string;
      xRaw: number;
      xLog: number;
      y: number;
      pop: number;
      cor: string;
    }> = [];

    let rotY = `% ${candidatoAlvo.nome}`;
    if (metrica === 'abstencao') rotY = 'Abstenção (%)';
    else if (metrica === 'brancos_nulos') rotY = 'Brancos e nulos (%)';
    else if (metrica === 'swing' && cargoDados.swing) rotY = 'Swing líquido 1º→2º (p.p.)';

    const candNum = String(candidatoAlvo.numero);

    for (const [ibge, meta] of Object.entries(municipiosMeta)) {
      const d = dadosTurno[ibge];
      if (!d) continue;
      const xRaw = eixoX === 'pib_per_capita' ? meta.pib_per_capita : meta.populacao_2022;
      const xLog = Math.log10(Math.max(xRaw, 1));
      let y = 0;
      if (metrica === 'abstencao') y = d.abst_pct;
      else if (metrica === 'brancos_nulos') y = d.bn_pct;
      else if (metrica === 'swing' && cargoDados.swing?.[ibge]) {
        y = cargoDados.swing[ibge].swing_liquido_pp;
      } else {
        y = d.validos > 0 ? ((d.votos[candNum] ?? 0) * 100) / d.validos : 0;
      }
      lista.push({
        ibge,
        nome: meta.nome,
        xRaw,
        xLog,
        y,
        pop: meta.populacao_2022,
        cor:
          metrica === 'swing'
            ? y >= 0
              ? '#C62828'
              : '#1B4F9C'
            : metrica === 'abstencao'
              ? '#0F4C5C'
              : metrica === 'brancos_nulos'
                ? '#6B21A8'
                : candidatoAlvo.cor,
      });
    }

    const xs = lista.map((p) => p.xLog);
    const ys = lista.map((p) => p.y);
    const r = calcularPearson(xs, ys);
    const yMed = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;

    return {
      pontos: lista,
      xMin: Math.min(...xs),
      xMax: Math.max(...xs),
      yMin: Math.min(...ys, metrica === 'swing' ? -4 : 0),
      yMax: Math.max(...ys, metrica === 'swing' ? 4 : 10),
      mediaY: yMed,
      pearson: r,
      rotuloY: rotY,
    };
  }, [municipiosMeta, cargoDados, turno, metrica, candidatoAlvo, eixoX]);

  const innerW = Math.max(largura - pad.left - pad.right, 100);
  const innerH = altura - pad.top - pad.bottom;

  const mapX = (xLog: number) =>
    pad.left + ((xLog - xMin) / Math.max(xMax - xMin, 0.01)) * innerW;
  const mapY = (y: number) =>
    pad.top + innerH - ((y - yMin) / Math.max(yMax - yMin, 0.01)) * innerH;

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const xTicks = [xMin, (xMin + xMax) / 2, xMax];

  const ativo = pontoAtivo ? pontos.find((p) => p.ibge === pontoAtivo) : null;

  return (
    <div className="grafico-box">
      <div className="grafico-topo">
        <div>
          <h3 className="secao-titulo" style={{ fontSize: 12.5 }}>
            {rotuloY} × {eixoX === 'pib_per_capita' ? 'PIB per capita (log)' : 'População (log)'}
          </h3>
          <span className="secao-dica">92 municípios do RJ · passe o mouse para destacar no mapa</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="correlacao-pill mono">
            r = {pearson !== null ? pearson.toFixed(2).replace('.', ',') : '—'}
          </span>
          <select
            aria-label="Variável do eixo X"
            className="select-controle"
            style={{ height: 26, fontSize: 11.5 }}
            value={eixoX}
            onChange={(e) => setEixoX(e.target.value as EixoXTipo)}
          >
            <option value="pib_per_capita">PIB per capita</option>
            <option value="populacao_2022">População</option>
          </select>
        </div>
      </div>

      <div ref={wrapRef} style={{ width: '100%' }}>
        <svg
          width={largura}
          height={altura}
          role="img"
          aria-label={`Gráfico de dispersão: ${rotuloY} contra ${eixoX === 'pib_per_capita' ? 'PIB per capita' : 'População'} nos 92 municípios do RJ`}
        >
          {/* Grade horizontal */}
          {yTicks.map((t, i) => {
            const py = mapY(t);
            return (
              <g key={i}>
                <line
                  x1={pad.left}
                  x2={largura - pad.right}
                  y1={py}
                  y2={py}
                  stroke="#E5E9E7"
                  strokeWidth={1}
                />
                <text
                  x={pad.left - 6}
                  y={py + 4}
                  textAnchor="end"
                  fontSize={10.5}
                  fill="#4B5754"
                  className="num"
                >
                  {metrica === 'swing' ? `${t.toFixed(0)}` : `${t.toFixed(0)}%`}
                </text>
              </g>
            );
          })}

          {/* Linha de média */}
          <line
            x1={pad.left}
            x2={largura - pad.right}
            y1={mapY(mediaY)}
            y2={mapY(mediaY)}
            stroke="#4B5754"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <text
            x={largura - pad.right - 2}
            y={Math.max(pad.top + 10, mapY(mediaY) - 4)}
            textAnchor="end"
            fontSize={10}
            fill="#4B5754"
          >
            Média mun.: {metrica === 'swing' ? formatarPp(mediaY, true) : formatarPct(mediaY)}
          </text>

          {/* Eixo X */}
          <line
            x1={pad.left}
            x2={largura - pad.right}
            y1={altura - pad.bottom}
            y2={altura - pad.bottom}
            stroke="#B5BFBA"
            strokeWidth={1}
          />
          {xTicks.map((t, i) => {
            const val = 10 ** t;
            const px = mapX(t);
            return (
              <text
                key={i}
                x={px}
                y={altura - 10}
                textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
                fontSize={10}
                fill="#4B5754"
                className="num"
              >
                {eixoX === 'pib_per_capita' ? formatarMoeda(val) : formatarCompacto(val)}
              </text>
            );
          })}

          {/* Pontos dos 92 municípios */}
          {pontos.map((p) => {
            const cx = mapX(p.xLog);
            const cy = mapY(p.y);
            const raio = Math.max(3.2, Math.min(10, Math.sqrt(p.pop) / 140));
            const sel = p.ibge === municipioSelecionado || p.ibge === pontoAtivo;
            return (
              <circle
                key={p.ibge}
                cx={cx}
                cy={cy}
                r={sel ? raio + 2 : raio}
                fill={p.cor}
                fillOpacity={sel ? 0.95 : 0.62}
                stroke={sel ? '#141918' : '#FFFFFF'}
                strokeWidth={sel ? 1.8 : 0.8}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => {
                  setPontoAtivo(p.ibge);
                  onHoverMunicipio(p.ibge);
                }}
                onMouseLeave={() => {
                  setPontoAtivo(null);
                  onHoverMunicipio(null);
                }}
                onClick={() => onSelecionarMunicipio(p.ibge)}
              />
            );
          })}
        </svg>
      </div>

      <div
        style={{
          minHeight: 18,
          fontSize: 11.5,
          color: 'var(--texto-sec)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        {ativo ? (
          <>
            <strong style={{ color: 'var(--texto)' }}>{ativo.nome}</strong>
            <span className="num">
              {eixoX === 'pib_per_capita'
                ? `PIB/hab ${formatarMoeda(ativo.xRaw)}`
                : `Pop. ${formatarCompacto(ativo.xRaw)}`}{' '}
              · {metrica === 'swing' ? formatarPp(ativo.y, true) : formatarPct(ativo.y)}
            </span>
          </>
        ) : (
          <span>Fonte socioeconômica: IBGE (Censo 2022 e PIB Municipal 2023)</span>
        )}
      </div>
    </div>
  );
}
