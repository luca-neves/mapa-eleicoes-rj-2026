import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, MapPin } from 'lucide-react';
import type {
  AbaPainel,
  CandidatoMeta,
  CargoDados,
  CargoId,
  LocalDrilldown,
  MetricaMapa,
  MunicipioDrilldown,
  MunicipioMeta,
} from '../types/dados';
import {
  formatarCompacto,
  formatarMoeda,
  formatarNumero,
  formatarPct,
  formatarPp,
  pluralizar,
} from '../utils/formatacao';
import { GraficoDispersao } from './GraficoDispersao';

interface PainelAnaliticoProps {
  municipiosMeta: Record<string, MunicipioMeta>;
  cargoDados: CargoDados;
  cargo: CargoId;
  turno: 1 | 2;
  metrica: MetricaMapa;
  candidatoFoco: CandidatoMeta | null;
  municipioSelecionado: string | null;
  localSelecionado: LocalDrilldown | null;
  drilldownMunicipio: MunicipioDrilldown | null;
  carregandoDrilldown: boolean;
  onSelecionarMunicipio: (codIbge: string | null) => void;
  onSelecionarLocal: (codIbge: string, localId: string) => void;
  onLimparLocal: () => void;
  onHoverMunicipio: (codIbge: string | null) => void;
  onToggleCandidatoFoco: (cand: CandidatoMeta) => void;
}

type ColOrdenacao = 'nome' | 'validos' | 'pct' | 'margem' | 'abst';
type SubVisaoMunicipio = 'bairros' | 'locais';

export function PainelAnalitico({
  municipiosMeta,
  cargoDados,
  cargo,
  turno,
  metrica,
  candidatoFoco,
  municipioSelecionado,
  localSelecionado,
  drilldownMunicipio,
  carregandoDrilldown,
  onSelecionarMunicipio,
  onSelecionarLocal,
  onLimparLocal,
  onHoverMunicipio,
  onToggleCandidatoFoco,
}: PainelAnaliticoProps) {
  const [aba, setAba] = useState<AbaPainel>('territorios');
  const [mostrarTodosCands, setMostrarTodosCands] = useState(false);
  const [filtroRegiao, setFiltroRegiao] = useState<string>('todas');
  const [buscaTabela, setBuscaTabela] = useState('');
  const [sortCol, setSortCol] = useState<ColOrdenacao>('validos');
  const [sortAsc, setSortAsc] = useState(false);
  const [subVisaoMun, setSubVisaoMun] = useState<SubVisaoMunicipio>('bairros');

  const candPorNumero = useMemo(() => {
    const m = new Map<number, CandidatoMeta>();
    for (const c of cargoDados.candidatos) m.set(c.numero, c);
    return m;
  }, [cargoDados.candidatos]);

  const dadosTurno = cargoDados.municipios[String(turno)] ?? {};
  const totalEstado = cargoDados.totais_estado[String(turno)];
  const chaveCT = `${cargo}_t${turno}`;

  const metaMunicipio = municipioSelecionado ? municipiosMeta[municipioSelecionado] : null;
  const resMunicipio = municipioSelecionado ? dadosTurno[municipioSelecionado] : null;
  const resLocal = localSelecionado ? localSelecionado.resultados[chaveCT] : null;

  // Calcula os 4 KPIs e o ranking de candidatos para o escopo ativo (Estado, Município ou Escola)
  const { kpis, rankingEscopo } = useMemo(() => {
    if (localSelecionado && resLocal) {
      const topOrdenado = Object.entries(resLocal.top)
        .map(([nrStr, votos]) => {
          const nr = Number(nrStr);
          const meta = candPorNumero.get(nr);
          return {
            numero: nr,
            nome: meta?.nome ?? `Candidato ${nr}`,
            partido: meta?.partido ?? '—',
            situacao: meta?.situacao ?? '—',
            anulado: meta?.anulado ?? false,
            cor: meta?.cor ?? '#64748B',
            votos,
            pct: resLocal.v > 0 ? (votos * 100) / resLocal.v : 0,
          };
        })
        .sort((a, b) => b.votos - a.votos);

      const compAprox = resLocal.v + (resLocal.br ?? 0) + (resLocal.nu ?? 0);
      const compNorm = cargo === 'senador' ? Math.round(compAprox / 2) : compAprox;
      const compPct = localSelecionado.aptos > 0 ? (compNorm * 100) / localSelecionado.aptos : 0;

      return {
        kpis: [
          {
            rotulo: 'Votos válidos',
            valor: formatarNumero(resLocal.v),
            detalhe: `${localSelecionado.secoes} ${pluralizar(localSelecionado.secoes, 'seção', 'seções')}`,
          },
          {
            rotulo: 'Eleitores aptos',
            valor: formatarNumero(localSelecionado.aptos),
            detalhe: `Zona ${localSelecionado.zona}`,
          },
          {
            rotulo: 'Comparecimento',
            valor: formatarPct(Math.min(100, compPct)),
            detalhe: `Br/Nul: ${formatarNumero((resLocal.br ?? 0) + (resLocal.nu ?? 0))}`,
          },
          {
            rotulo: 'Margem s/ 2º',
            valor: formatarPp(resLocal.m, true),
            detalhe: `Líder: ${formatarPct(resLocal.p)}`,
          },
        ],
        rankingEscopo: topOrdenado,
      };
    }

    if (metaMunicipio && resMunicipio) {
      const lista = cargoDados.candidatos
        .map((c) => {
          const v = resMunicipio.votos[String(c.numero)] ?? 0;
          return {
            ...c,
            votos: v,
            pct: c.anulado ? 0 : resMunicipio.validos > 0 ? (v * 100) / resMunicipio.validos : 0,
          };
        })
        .filter((c) => c.votos > 0)
        .sort((a, b) => b.votos - a.votos);

      const sw = cargo === 'presidente' && cargoDados.swing ? cargoDados.swing[metaMunicipio.cod_ibge] : null;
      const quartoKpi =
        metrica === 'swing' && sw
          ? {
              rotulo: 'Swing 1º → 2º',
              valor: formatarPp(sw.swing_liquido_pp, true),
              detalhe: `Lula ${formatarPp(sw.delta_13_pp, true)}`,
            }
          : {
              rotulo: 'Margem s/ 2º',
              valor: formatarPp(resMunicipio.margem_pp, true),
              detalhe: `HHI ${formatarNumero(resMunicipio.hhi)}`,
            };

      return {
        kpis: [
          {
            rotulo: 'Votos válidos',
            valor: formatarCompacto(resMunicipio.validos),
            detalhe: `Aptos: ${formatarCompacto(resMunicipio.aptos)}`,
          },
          {
            rotulo: 'Comparecimento',
            valor: formatarPct((resMunicipio.comp * 100) / (resMunicipio.aptos || 1)),
            detalhe: formatarCompacto(resMunicipio.comp),
          },
          {
            rotulo: 'Abstenção',
            valor: formatarPct(resMunicipio.abst_pct),
            detalhe: `Br/Nul ${formatarPct(resMunicipio.bn_pct)}`,
          },
          quartoKpi,
        ],
        rankingEscopo: lista,
      };
    }

    // Nível Estado do RJ
    const listaEst = cargoDados.candidatos
      .map((c) => {
        const votos = turno === 2 ? (c.votos_estado_t2 ?? 0) : c.votos_estado_t1;
        const pct = turno === 2 ? (c.pct_estado_t2 ?? 0) : c.pct_estado_t1;
        return { ...c, votos, pct };
      })
      .filter((c) => c.votos > 0)
      .sort((a, b) => b.votos - a.votos);

    const validosOrd = listaEst.filter((c) => !c.anulado);
    const margemEst =
      validosOrd.length >= 2 ? validosOrd[0].pct - validosOrd[1].pct : validosOrd[0]?.pct ?? 0;

    const compPct = totalEstado.aptos > 0 ? (totalEstado.comp * 100) / totalEstado.aptos : 0;
    const abstPct = totalEstado.aptos > 0 ? (totalEstado.abst * 100) / totalEstado.aptos : 0;
    const bnDenom = cargo === 'senador' ? totalEstado.comp * 2 : totalEstado.comp;
    const bnPct = bnDenom > 0 ? ((totalEstado.brancos + totalEstado.nulos) * 100) / bnDenom : 0;

    return {
      kpis: [
        {
          rotulo: 'Votos válidos',
          valor: formatarCompacto(totalEstado.validos_nom),
          detalhe: `Aptos: ${formatarCompacto(totalEstado.aptos)}`,
        },
        {
          rotulo: 'Comparecimento',
          valor: formatarPct(compPct),
          detalhe: formatarCompacto(totalEstado.comp),
        },
        {
          rotulo: 'Abstenção',
          valor: formatarPct(abstPct),
          detalhe: `Br/Nul ${formatarPct(bnPct)}`,
        },
        {
          rotulo: metrica === 'swing' ? 'Ganho Lula 1º→2º' : 'Margem RJ',
          valor:
            metrica === 'swing' && cargo === 'presidente'
              ? '+7,5 p.p.'
              : formatarPp(margemEst, true),
          detalhe:
            metrica === 'swing' && cargo === 'presidente'
              ? 'Flávio +0,1 p.p.'
              : `1º: ${validosOrd[0]?.nome ?? '—'}`,
        },
      ],
      rankingEscopo: listaEst,
    };
  }, [
    localSelecionado,
    resLocal,
    metaMunicipio,
    resMunicipio,
    cargoDados,
    cargo,
    turno,
    metrica,
    totalEstado,
    candPorNumero,
  ]);

  // Mesorregiões distintas para filtro e tabela socioeconômica
  const mesorregioes = useMemo(() => {
    const s = new Set<string>();
    for (const m of Object.values(municipiosMeta)) s.add(m.mesorregiao);
    return Array.from(s).sort();
  }, [municipiosMeta]);

  // Tabela dos 92 municípios ordenada
  const linhasMunicipios = useMemo(() => {
    const q = buscaTabela.trim().toLowerCase();
    const rows = Object.entries(municipiosMeta)
      .filter(([, m]) => {
        if (filtroRegiao !== 'todas' && m.mesorregiao !== filtroRegiao) return false;
        if (q && !m.nome.toLowerCase().includes(q)) return false;
        return true;
      })
      .map(([ibge, m]) => {
        const d = dadosTurno[ibge];
        const venc = d ? candPorNumero.get(d.vencedor) : undefined;
        const pctAlvo =
          metrica === 'candidato' && candidatoFoco && d
            ? d.validos > 0
              ? ((d.votos[String(candidatoFoco.numero)] ?? 0) * 100) / d.validos
              : 0
            : d?.pct_vencedor ?? 0;
        const sw = cargo === 'presidente' && cargoDados.swing ? cargoDados.swing[ibge] : null;
        return {
          ibge,
          nome: m.nome,
          mesorregiao: m.mesorregiao,
          validos: d?.validos ?? 0,
          pct: pctAlvo,
          margem: metrica === 'swing' && sw ? sw.swing_liquido_pp : d?.margem_pp ?? 0,
          abst: d?.abst_pct ?? 0,
          vencNome: venc?.nome ?? '—',
          vencCor: venc?.cor ?? '#64748B',
        };
      });

    rows.sort((a, b) => {
      const mul = sortAsc ? 1 : -1;
      if (sortCol === 'nome') return a.nome.localeCompare(b.nome, 'pt-BR') * mul;
      return (a[sortCol] - b[sortCol]) * mul;
    });
    return rows;
  }, [
    municipiosMeta,
    dadosTurno,
    filtroRegiao,
    buscaTabela,
    candPorNumero,
    metrica,
    candidatoFoco,
    cargo,
    cargoDados.swing,
    sortCol,
    sortAsc,
  ]);

  // Resumo por mesorregião (aba Socioeconomia)
  const resumoMesorregioes = useMemo(() => {
    const acc = new Map<
      string,
      { regiao: string; muns: number; pop: number; pibTotal: number; validos: number; abst: number; aptos: number; votosLider: number }
    >();
    const lider = candidatoFoco ?? cargoDados.candidatos.find((c) => !c.anulado) ?? cargoDados.candidatos[0];
    const kLider = String(lider.numero);

    for (const [ibge, m] of Object.entries(municipiosMeta)) {
      const d = dadosTurno[ibge];
      if (!d) continue;
      const cur = acc.get(m.mesorregiao) ?? {
        regiao: m.mesorregiao,
        muns: 0,
        pop: 0,
        pibTotal: 0,
        validos: 0,
        abst: 0,
        aptos: 0,
        votosLider: 0,
      };
      cur.muns += 1;
      cur.pop += m.populacao_2022;
      cur.pibTotal += m.pib_mil_2023 * 1000;
      cur.validos += d.validos;
      cur.abst += d.abst;
      cur.aptos += d.aptos;
      cur.votosLider += d.votos[kLider] ?? 0;
      acc.set(m.mesorregiao, cur);
    }

    return {
      lider,
      linhas: Array.from(acc.values())
        .map((r) => ({
          ...r,
          pibPc: r.pop > 0 ? r.pibTotal / r.pop : 0,
          pctLider: r.validos > 0 ? (r.votosLider * 100) / r.validos : 0,
          abstPct: r.aptos > 0 ? (r.abst * 100) / r.aptos : 0,
        }))
        .sort((a, b) => b.validos - a.validos),
    };
  }, [municipiosMeta, dadosTurno, candidatoFoco, cargoDados.candidatos]);

  // Estatísticas da aba Comparativo (Swing em Presidente; Competitividade & HHI nos demais)
  const dadosComparativo = useMemo(() => {
    if (cargo === 'presidente' && cargoDados.swing) {
      const lista = Object.entries(cargoDados.swing).map(([ibge, sw]) => ({
        ibge,
        nome: municipiosMeta[ibge]?.nome ?? ibge,
        ...sw,
      }));
      const viradas = lista.filter((x) => x.virou);
      const topLula = [...lista].sort((a, b) => b.delta_13_pp - a.delta_13_pp).slice(0, 6);
      const topFlavio = [...lista].sort((a, b) => b.delta_22_pp - a.delta_22_pp).slice(0, 6);
      return { tipo: 'swing' as const, viradas, topLula, topFlavio };
    }

    const lista = Object.entries(dadosTurno).map(([ibge, d]) => ({
      ibge,
      nome: municipiosMeta[ibge]?.nome ?? ibge,
      margem: d.margem_pp,
      hhi: d.hhi,
      venc: candPorNumero.get(d.vencedor),
    }));
    const faixas = [
      { rotulo: 'Acirrado (< 5 p.p.)', qtd: lista.filter((x) => x.margem < 5).length },
      { rotulo: 'Competitivo (5–15 p.p.)', qtd: lista.filter((x) => x.margem >= 5 && x.margem < 15).length },
      { rotulo: 'Confortável (15–30 p.p.)', qtd: lista.filter((x) => x.margem >= 15 && x.margem < 30).length },
      { rotulo: 'Dominante (> 30 p.p.)', qtd: lista.filter((x) => x.margem >= 30).length },
    ];
    const maisAcirrados = [...lista].sort((a, b) => a.margem - b.margem).slice(0, 8);
    return { tipo: 'competitividade' as const, faixas, maisAcirrados };
  }, [cargo, cargoDados.swing, dadosTurno, municipiosMeta, candPorNumero]);

  const alternarOrdenacao = (col: ColOrdenacao) => {
    if (sortCol === col) setSortAsc((v) => !v);
    else {
      setSortCol(col);
      setSortAsc(col === 'nome');
    }
  };

  const candAlvoDispersao =
    candidatoFoco ?? cargoDados.candidatos.find((c) => !c.anulado) ?? cargoDados.candidatos[0];
  const limiteCands = mostrarTodosCands ? rankingEscopo.length : 6;
  const qSub = buscaTabela.trim().toLowerCase();

  return (
    <aside className="coluna-painel" aria-label="Painel analítico detalhado">
      {/* Cabeçalho do escopo ativo */}
      <div className="painel-secao">
        <div className="painel-header">
          <div style={{ minWidth: 0 }}>
            <div className="painel-escopo-tag">
              {localSelecionado
                ? `Local de votação · ${metaMunicipio?.nome ?? ''} · Zona ${localSelecionado.zona}`
                : metaMunicipio
                  ? `Município · ${metaMunicipio.mesorregiao} · IBGE ${metaMunicipio.cod_ibge}`
                  : `Estado do Rio de Janeiro · ${cargoDados.nome} (${turno}º Turno)`}
            </div>
            <h2 className="painel-titulo">
              {localSelecionado
                ? localSelecionado.nome
                : metaMunicipio
                  ? metaMunicipio.nome
                  : 'Panorama Estadual — RJ'}
            </h2>
            {localSelecionado ? (
              <div className="painel-meta-linha">
                <span>Bairro: {localSelecionado.bairro}</span>
                <span>{localSelecionado.endereco}</span>
                <span className="mono" style={{ fontSize: 11.5 }}>
                  {localSelecionado.lat.toFixed(4)}, {localSelecionado.lon.toFixed(4)}
                </span>
              </div>
            ) : metaMunicipio ? (
              <div className="painel-meta-linha num">
                <span>Pop. {formatarNumero(metaMunicipio.populacao_2022)} (Censo 2022)</span>
                <span>PIB/hab {formatarMoeda(metaMunicipio.pib_per_capita)} (2023)</span>
              </div>
            ) : (
              <div className="painel-meta-linha">
                <span>Clique num município no mapa ou na tabela para abrir bairros e escolas.</span>
              </div>
            )}
          </div>

          {localSelecionado ? (
            <button type="button" className="btn-voltar" onClick={onLimparLocal}>
              Voltar ao município
            </button>
          ) : metaMunicipio ? (
            <button type="button" className="btn-voltar" onClick={() => onSelecionarMunicipio(null)}>
              Voltar ao RJ
            </button>
          ) : null}
        </div>
      </div>

      {/* Faixa de 4 KPIs separados por fios */}
      <div className="kpis-faixa">
        {kpis.map((k) => (
          <div key={k.rotulo} className="kpi-celula">
            <div className="kpi-rotulo">{k.rotulo}</div>
            <div className="kpi-valor num">{k.valor}</div>
            <div className="kpi-detalhe num" title={k.detalhe}>
              {k.detalhe}
            </div>
          </div>
        ))}
      </div>

      {/* Ranking de candidatos clicável */}
      <div className="painel-secao">
        <div className="secao-cabecalho">
          <h3 className="secao-titulo">Desempenho por candidato</h3>
          <span className="secao-dica">
            {candidatoFoco && metrica === 'candidato'
              ? `Reduto ativo: ${candidatoFoco.nome}`
              : 'Clique para ver redutos no mapa'}
          </span>
        </div>

        <div className="cand-lista">
          {rankingEscopo.slice(0, limiteCands).map((c) => {
            const ativo = metrica === 'candidato' && candidatoFoco?.numero === c.numero;
            const metaFull = candPorNumero.get(c.numero);
            return (
              <button
                key={c.numero}
                type="button"
                className="cand-linha"
                data-ativo={ativo}
                disabled={!metaFull}
                onClick={() => metaFull && onToggleCandidatoFoco(metaFull)}
              >
                <div className="cand-topo">
                  <span className="cand-cor" style={{ backgroundColor: c.cor }} />
                  <span className="cand-nome" title={c.nome}>
                    {c.nome}
                  </span>
                  <span className="cand-partido">{c.partido}</span>
                  {c.situacao === 'ELEITO' && <span className="selo selo-eleito">ELEITO</span>}
                  {c.situacao === '2º TURNO' && turno === 1 && (
                    <span className="selo selo-turno">2º T</span>
                  )}
                  {c.anulado && <span className="selo selo-anulado">ANULADO</span>}
                </div>

                <div className="cand-numeros num">
                  <span className="cand-pct">{c.anulado ? 'Sub jud.' : formatarPct(c.pct)}</span>
                  <span className="cand-votos">{formatarNumero(c.votos)}</span>
                </div>

                <div className="barra-trilho" aria-hidden="true">
                  <div
                    className="barra-fill"
                    style={{
                      width: `${Math.min(100, c.anulado ? 0 : c.pct)}%`,
                      backgroundColor: c.cor,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {rankingEscopo.length > 6 && (
          <button
            type="button"
            className="btn-ver-mais"
            onClick={() => setMostrarTodosCands((v) => !v)}
          >
            {mostrarTodosCands
              ? 'Recolher lista'
              : `Ver mais ${rankingEscopo.length - 6} ${pluralizar(rankingEscopo.length - 6, 'candidato', 'candidatos')}`}
          </button>
        )}
      </div>

      {/* Abas inferiores contextuais */}
      <div className="abas-barra" role="tablist" aria-label="Análises detalhadas">
        <button
          type="button"
          role="tab"
          className="aba-btn"
          aria-selected={aba === 'territorios'}
          onClick={() => setAba('territorios')}
        >
          {metaMunicipio ? 'Bairros e escolas' : 'Municípios (92)'}
        </button>
        <button
          type="button"
          role="tab"
          className="aba-btn"
          aria-selected={aba === 'socioeconomia'}
          onClick={() => setAba('socioeconomia')}
        >
          Socioeconomia IBGE
        </button>
        <button
          type="button"
          role="tab"
          className="aba-btn"
          aria-selected={aba === 'comparativo'}
          onClick={() => setAba('comparativo')}
        >
          {cargo === 'presidente' ? 'Migração 1º→2º' : 'Competitividade'}
        </button>
      </div>

      <div className="aba-conteudo">
        {/* ABA 1: TERRITÓRIOS (Estado = 92 municípios; Município = Bairros e Escolas) */}
        {aba === 'territorios' && !metaMunicipio && (
          <>
            <div className="filtros-linha">
              <input
                type="search"
                className="input-inline"
                placeholder="Filtrar município..."
                aria-label="Filtrar tabela de municípios"
                value={buscaTabela}
                onChange={(e) => setBuscaTabela(e.target.value)}
              />
              <select
                aria-label="Filtrar por mesorregião"
                className="select-controle"
                value={filtroRegiao}
                onChange={(e) => setFiltroRegiao(e.target.value)}
              >
                <option value="todas">Todas mesorregiões</option>
                {mesorregioes.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {linhasMunicipios.length === 0 ? (
              <div className="estado-vazio">
                Nenhum município encontrado para "{buscaTabela}". Limpe o filtro para ver os 92
                municípios.
              </div>
            ) : (
              <div className="tabela-wrap">
                <table className="tabela-dados" aria-label="Resultados por município do RJ">
                  <thead>
                    <tr>
                      <th>
                        <button
                          type="button"
                          className="th-sort"
                          onClick={() => alternarOrdenacao('nome')}
                        >
                          Município
                          {sortCol === 'nome' &&
                            (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="col-num">
                        <button
                          type="button"
                          className="th-sort"
                          onClick={() => alternarOrdenacao('pct')}
                        >
                          {metrica === 'candidato' && candidatoFoco ? '% Foco' : 'Líder'}
                          {sortCol === 'pct' &&
                            (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="col-num">
                        <button
                          type="button"
                          className="th-sort"
                          onClick={() => alternarOrdenacao('margem')}
                        >
                          {metrica === 'swing' ? 'Swing' : 'Margem'}
                          {sortCol === 'margem' &&
                            (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                      <th className="col-num">
                        <button
                          type="button"
                          className="th-sort"
                          onClick={() => alternarOrdenacao('validos')}
                        >
                          Válidos
                          {sortCol === 'validos' &&
                            (sortAsc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasMunicipios.map((r) => (
                      <tr
                        key={r.ibge}
                        className="linha-clicavel"
                        data-selecionado={r.ibge === municipioSelecionado}
                        onMouseEnter={() => onHoverMunicipio(r.ibge)}
                        onMouseLeave={() => onHoverMunicipio(null)}
                        onClick={() => onSelecionarMunicipio(r.ibge)}
                      >
                        <td className="celula-nome" title={`${r.nome} (${r.mesorregiao})`}>
                          {r.nome}
                          <span className="celula-sub">{r.vencNome}</span>
                        </td>
                        <td className="col-num num" style={{ fontWeight: 600 }}>
                          <span
                            style={{
                              display: 'inline-block',
                              width: 7,
                              height: 7,
                              borderRadius: 2,
                              backgroundColor:
                                metrica === 'candidato' && candidatoFoco
                                  ? candidatoFoco.cor
                                  : r.vencCor,
                              marginRight: 5,
                            }}
                          />
                          {formatarPct(r.pct)}
                        </td>
                        <td className="col-num num">{formatarPp(r.margem, true)}</td>
                        <td className="col-num num">{formatarCompacto(r.validos)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ABA 1 (DRILL-DOWN DO MUNICÍPIO): Bairros e Locais de votação */}
        {aba === 'territorios' && metaMunicipio && (
          <>
            <div className="filtros-linha">
              <div className="grupo-segmentado" role="group" aria-label="Alternar bairros ou escolas">
                <button
                  type="button"
                  className="btn-seg"
                  aria-pressed={subVisaoMun === 'bairros'}
                  onClick={() => setSubVisaoMun('bairros')}
                >
                  Bairros ({drilldownMunicipio?.bairros.length ?? '…'})
                </button>
                <button
                  type="button"
                  className="btn-seg"
                  aria-pressed={subVisaoMun === 'locais'}
                  onClick={() => setSubVisaoMun('locais')}
                >
                  Escolas ({drilldownMunicipio?.locais.length ?? '…'})
                </button>
              </div>
              <input
                type="search"
                className="input-inline"
                placeholder={subVisaoMun === 'bairros' ? 'Filtrar bairro...' : 'Filtrar escola ou bairro...'}
                aria-label="Filtrar bairros ou locais de votação"
                value={buscaTabela}
                onChange={(e) => setBuscaTabela(e.target.value)}
              />
            </div>

            {carregandoDrilldown || !drilldownMunicipio ? (
              <div className="estado-vazio">Carregando bairros e locais de votação de {metaMunicipio.nome}...</div>
            ) : subVisaoMun === 'bairros' ? (
              <div className="tabela-wrap">
                <table className="tabela-dados" aria-label={`Resultados por bairro em ${metaMunicipio.nome}`}>
                  <thead>
                    <tr>
                      <th>Bairro</th>
                      <th className="col-num">Líder</th>
                      <th className="col-num">Margem</th>
                      <th className="col-num">Locais</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drilldownMunicipio.bairros
                      .filter((b) => !qSub || b.bairro.toLowerCase().includes(qSub))
                      .slice(0, 80)
                      .map((b) => {
                        const r = b.resultados[chaveCT];
                        const venc = r ? candPorNumero.get(r.w) : undefined;
                        return (
                          <tr key={b.bairro}>
                            <td className="celula-nome" title={b.bairro}>
                              {b.bairro}
                              <span className="celula-sub">{venc?.nome ?? '—'}</span>
                            </td>
                            <td className="col-num num" style={{ fontWeight: 600 }}>
                              {r ? formatarPct(r.p) : '—'}
                            </td>
                            <td className="col-num num">{r ? formatarPp(r.m, true) : '—'}</td>
                            <td className="col-num num">{b.locais}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="tabela-wrap">
                <table className="tabela-dados" aria-label={`Locais de votação em ${metaMunicipio.nome}`}>
                  <thead>
                    <tr>
                      <th>Local de votação</th>
                      <th className="col-num">Líder</th>
                      <th className="col-num">Margem</th>
                      <th className="col-num">Aptos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drilldownMunicipio.locais
                      .filter(
                        (l) =>
                          !qSub ||
                          l.nome.toLowerCase().includes(qSub) ||
                          l.bairro.toLowerCase().includes(qSub),
                      )
                      .slice(0, 80)
                      .map((l) => {
                        const r = l.resultados[chaveCT];
                        const venc = r ? candPorNumero.get(r.w) : undefined;
                        return (
                          <tr
                            key={l.id}
                            className="linha-clicavel"
                            data-selecionado={localSelecionado?.id === l.id}
                            onClick={() => onSelecionarLocal(metaMunicipio.cod_ibge, l.id)}
                          >
                            <td className="celula-nome" title={`${l.nome} — ${l.bairro}`}>
                              <MapPin
                                size={11}
                                style={{ verticalAlign: '-1px', marginRight: 4, color: 'var(--texto-sec)' }}
                              />
                              {l.nome}
                              <span className="celula-sub">
                                {l.bairro} · {venc?.nome ?? '—'}
                              </span>
                            </td>
                            <td className="col-num num" style={{ fontWeight: 600 }}>
                              {r ? formatarPct(r.p) : '—'}
                            </td>
                            <td className="col-num num">{r ? formatarPp(r.m, true) : '—'}</td>
                            <td className="col-num num">{formatarNumero(l.aptos)}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ABA 2: SOCIOECONOMIA IBGE */}
        {aba === 'socioeconomia' && (
          <>
            <GraficoDispersao
              municipiosMeta={municipiosMeta}
              cargoDados={cargoDados}
              turno={turno}
              metrica={metrica}
              candidatoAlvo={candAlvoDispersao}
              municipioSelecionado={municipioSelecionado}
              onHoverMunicipio={onHoverMunicipio}
              onSelecionarMunicipio={(ibge) => onSelecionarMunicipio(ibge)}
            />

            <h3 className="secao-titulo" style={{ marginBottom: 8 }}>
              Desempenho por mesorregião IBGE ({resumoMesorregioes.lider.nome})
            </h3>
            <div className="tabela-wrap">
              <table className="tabela-dados" aria-label="Resumo por mesorregião fluminense">
                <thead>
                  <tr>
                    <th>Mesorregião</th>
                    <th className="col-num">Muns.</th>
                    <th className="col-num">% {resumoMesorregioes.lider.partido}</th>
                    <th className="col-num">Abst.</th>
                    <th className="col-num">PIB/hab</th>
                  </tr>
                </thead>
                <tbody>
                  {resumoMesorregioes.linhas.map((r) => (
                    <tr key={r.regiao}>
                      <td style={{ fontWeight: 500 }}>{r.regiao}</td>
                      <td className="col-num num">{r.muns}</td>
                      <td className="col-num num" style={{ fontWeight: 600 }}>
                        {formatarPct(r.pctLider)}
                      </td>
                      <td className="col-num num">{formatarPct(r.abstPct)}</td>
                      <td className="col-num num">{formatarMoeda(r.pibPc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ABA 3: MIGRAÇÃO 1º->2º (Presidente) ou COMPETITIVIDADE / HHI */}
        {aba === 'comparativo' && dadosComparativo.tipo === 'swing' && (
          <>
            <div className="grafico-box">
              <h3 className="secao-titulo" style={{ marginBottom: 4 }}>
                Resumo da migração 1º → 2º turno no RJ
              </h3>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--texto-sec)' }}>
                <strong>{dadosComparativo.viradas.length}</strong>{' '}
                {pluralizar(dadosComparativo.viradas.length, 'município mudou', 'municípios mudaram')}{' '}
                de vencedor entre os turnos. Clique em qualquer cidade abaixo para focar no mapa.
              </p>
            </div>

            <h3 className="secao-titulo" style={{ marginBottom: 6 }}>
              Maiores avanços de Lula (PT) do 1º para o 2º turno
            </h3>
            <div className="tabela-wrap" style={{ marginBottom: 12 }}>
              <table className="tabela-dados" aria-label="Maiores avanços de Lula entre turnos">
                <thead>
                  <tr>
                    <th>Município</th>
                    <th className="col-num">Δ Lula</th>
                    <th className="col-num">Δ Flávio</th>
                    <th className="col-num">Δ Abst.</th>
                  </tr>
                </thead>
                <tbody>
                  {dadosComparativo.topLula.map((x) => (
                    <tr
                      key={x.ibge}
                      className="linha-clicavel"
                      onMouseEnter={() => onHoverMunicipio(x.ibge)}
                      onMouseLeave={() => onHoverMunicipio(null)}
                      onClick={() => onSelecionarMunicipio(x.ibge)}
                    >
                      <td style={{ fontWeight: 500 }}>
                        {x.nome} {x.virou && <span className="selo selo-turno">VIROU</span>}
                      </td>
                      <td className="col-num num" style={{ color: '#C62828', fontWeight: 700 }}>
                        {formatarPp(x.delta_13_pp, true)}
                      </td>
                      <td className="col-num num">{formatarPp(x.delta_22_pp, true)}</td>
                      <td className="col-num num">{formatarPp(x.delta_abst_pp, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="secao-titulo" style={{ marginBottom: 6 }}>
              Maiores avanços de Flávio Bolsonaro (PL) do 1º para o 2º turno
            </h3>
            <div className="tabela-wrap">
              <table className="tabela-dados" aria-label="Maiores avanços de Flávio Bolsonaro entre turnos">
                <thead>
                  <tr>
                    <th>Município</th>
                    <th className="col-num">Δ Flávio</th>
                    <th className="col-num">Δ Lula</th>
                    <th className="col-num">Δ Abst.</th>
                  </tr>
                </thead>
                <tbody>
                  {dadosComparativo.topFlavio.map((x) => (
                    <tr
                      key={x.ibge}
                      className="linha-clicavel"
                      onMouseEnter={() => onHoverMunicipio(x.ibge)}
                      onMouseLeave={() => onHoverMunicipio(null)}
                      onClick={() => onSelecionarMunicipio(x.ibge)}
                    >
                      <td style={{ fontWeight: 500 }}>
                        {x.nome} {x.virou && <span className="selo selo-turno">VIROU</span>}
                      </td>
                      <td className="col-num num" style={{ color: '#1B4F9C', fontWeight: 700 }}>
                        {formatarPp(x.delta_22_pp, true)}
                      </td>
                      <td className="col-num num">{formatarPp(x.delta_13_pp, true)}</td>
                      <td className="col-num num">{formatarPp(x.delta_abst_pp, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {aba === 'comparativo' && dadosComparativo.tipo === 'competitividade' && (
          <>
            <div className="grafico-box">
              <h3 className="secao-titulo" style={{ marginBottom: 8 }}>
                Distribuição de margem de vitória nos 92 municípios
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {dadosComparativo.faixas.map((f) => (
                  <div key={f.rotulo} style={{ display: 'grid', gridTemplateColumns: '155px 1fr 40px', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    <span style={{ color: 'var(--texto-sec)' }}>{f.rotulo}</span>
                    <div className="barra-trilho" style={{ gridColumn: 'auto', height: 7 }}>
                      <div
                        className="barra-fill"
                        style={{ width: `${(f.qtd / 92) * 100}%`, backgroundColor: 'var(--texto)' }}
                      />
                    </div>
                    <strong className="num" style={{ textAlign: 'right' }}>
                      {f.qtd}
                    </strong>
                  </div>
                ))}
              </div>
            </div>

            <h3 className="secao-titulo" style={{ marginBottom: 6 }}>
              Municípios mais disputados (menor margem sobre o 2º colocado)
            </h3>
            <div className="tabela-wrap">
              <table className="tabela-dados" aria-label="Municípios mais disputados no RJ">
                <thead>
                  <tr>
                    <th>Município</th>
                    <th>Vencedor</th>
                    <th className="col-num">Margem</th>
                    <th className="col-num">HHI</th>
                  </tr>
                </thead>
                <tbody>
                  {dadosComparativo.maisAcirrados.map((x) => (
                    <tr
                      key={x.ibge}
                      className="linha-clicavel"
                      onMouseEnter={() => onHoverMunicipio(x.ibge)}
                      onMouseLeave={() => onHoverMunicipio(null)}
                      onClick={() => onSelecionarMunicipio(x.ibge)}
                    >
                      <td style={{ fontWeight: 500 }}>{x.nome}</td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 7,
                            height: 7,
                            borderRadius: 2,
                            backgroundColor: x.venc?.cor ?? '#64748B',
                            marginRight: 5,
                          }}
                        />
                        {x.venc?.nome ?? '—'}
                      </td>
                      <td className="col-num num" style={{ fontWeight: 700 }}>
                        {formatarPp(x.margem, true)}
                      </td>
                      <td className="col-num mono">{formatarNumero(x.hhi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
