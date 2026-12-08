import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Layers, Search, X } from 'lucide-react';
import type {
  CandidatoMeta,
  CargoDados,
  CargoId,
  LocalDrilldown,
  MetricaMapa,
  MunicipioDrilldown,
  MunicipioMeta,
} from '../types/dados';
import {
  corPorConcentracao,
  corPorMargem,
  corPorSwing,
  corSequencialNeutra,
  formatarNumero,
  formatarPct,
  formatarPp,
  pluralizar,
} from '../utils/formatacao';

interface MapaRJProps {
  malha: GeoJSON.FeatureCollection;
  locaisGeo: GeoJSON.FeatureCollection | null;
  municipiosMeta: Record<string, MunicipioMeta>;
  cargoDados: CargoDados;
  cargo: CargoId;
  turno: 1 | 2;
  metrica: MetricaMapa;
  candidatoFoco: CandidatoMeta | null;
  municipioSelecionado: string | null;
  municipioHoverExterno: string | null;
  localSelecionado: LocalDrilldown | null;
  drilldownMunicipio: MunicipioDrilldown | null;
  onSelecionarMunicipio: (codIbge: string | null) => void;
  onSelecionarLocal: (codIbge: string, localId: string) => void;
}

interface TooltipInfo {
  x: number;
  y: number;
  tipo: 'municipio' | 'local';
  titulo: string;
  subtitulo: string;
  linhas: Array<{ rotulo: string; valor: string; cor?: string }>;
}

const BOUNDS_RJ: [[number, number], [number, number]] = [
  [-44.95, -23.42],
  [-40.92, -20.72],
];

function prefereMovimentoReduzido(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function MapaRJ({
  malha,
  locaisGeo,
  municipiosMeta,
  cargoDados,
  cargo,
  turno,
  metrica,
  candidatoFoco,
  municipioSelecionado,
  municipioHoverExterno,
  localSelecionado,
  drilldownMunicipio,
  onSelecionarMunicipio,
  onSelecionarLocal,
}: MapaRJProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapaProntoRef = useRef(false);

  const [mostrarEscolasForcado, setMostrarEscolasForcado] = useState(false);
  const [zoomAtual, setZoomAtual] = useState(7.3);
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);
  const [buscaTexto, setBuscaTexto] = useState('');
  const [buscaAberta, setBuscaAberta] = useState(false);

  const escolasVisiveis = mostrarEscolasForcado || zoomAtual >= 10.1;

  // Mapa rápido de candidato por número
  const candPorNumero = useMemo(() => {
    const m = new Map<number, CandidatoMeta>();
    for (const c of cargoDados.candidatos) {
      m.set(c.numero, c);
    }
    return m;
  }, [cargoDados.candidatos]);

  // Calcula cores e faixas para os 92 municípios conforme métrica ativa
  const { coresMunicipios, faixaEscala, partidosVencedores } = useMemo(() => {
    const dadosTurno = cargoDados.municipios[String(turno)] ?? {};
    const cores: Record<string, string> = {};
    const contagemVenc = new Map<number, number>();

    let minVal = Infinity;
    let maxVal = -Infinity;

    if (metrica === 'candidato' && candidatoFoco) {
      const k = String(candidatoFoco.numero);
      for (const d of Object.values(dadosTurno)) {
        const pct = d.validos > 0 ? ((d.votos[k] ?? 0) * 100) / d.validos : 0;
        if (pct < minVal) minVal = pct;
        if (pct > maxVal) maxVal = pct;
      }
      for (const [ibge, d] of Object.entries(dadosTurno)) {
        const pct = d.validos > 0 ? ((d.votos[k] ?? 0) * 100) / d.validos : 0;
        cores[ibge] = corPorConcentracao(candidatoFoco.cor, pct, maxVal);
      }
    } else if (metrica === 'swing' && cargoDados.swing) {
      for (const [ibge, sw] of Object.entries(cargoDados.swing)) {
        cores[ibge] = corPorSwing(sw.swing_liquido_pp);
      }
      minVal = -12;
      maxVal = 12;
    } else if (metrica === 'abstencao') {
      for (const d of Object.values(dadosTurno)) {
        if (d.abst_pct < minVal) minVal = d.abst_pct;
        if (d.abst_pct > maxVal) maxVal = d.abst_pct;
      }
      for (const [ibge, d] of Object.entries(dadosTurno)) {
        cores[ibge] = corSequencialNeutra(d.abst_pct, minVal, maxVal, '#0F4C5C');
      }
    } else if (metrica === 'brancos_nulos') {
      for (const d of Object.values(dadosTurno)) {
        if (d.bn_pct < minVal) minVal = d.bn_pct;
        if (d.bn_pct > maxVal) maxVal = d.bn_pct;
      }
      for (const [ibge, d] of Object.entries(dadosTurno)) {
        cores[ibge] = corSequencialNeutra(d.bn_pct, minVal, maxVal, '#6B21A8');
      }
    } else {
      // vencedor + margem
      for (const [ibge, d] of Object.entries(dadosTurno)) {
        const cand = candPorNumero.get(d.vencedor);
        const corBase = cand?.cor ?? '#64748B';
        cores[ibge] = corPorMargem(corBase, d.margem_pp);
        contagemVenc.set(d.vencedor, (contagemVenc.get(d.vencedor) ?? 0) + 1);
      }
    }

    const topVenc = Array.from(contagemVenc.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([num, qtd]) => ({
        cand: candPorNumero.get(num),
        qtd,
      }))
      .filter((x): x is { cand: CandidatoMeta; qtd: number } => Boolean(x.cand));

    return {
      coresMunicipios: cores,
      faixaEscala: {
        min: Number.isFinite(minVal) ? minVal : 0,
        max: Number.isFinite(maxVal) ? maxVal : 100,
      },
      partidosVencedores: topVenc,
    };
  }, [cargoDados, turno, metrica, candidatoFoco, candPorNumero]);

  // Ref de callbacks mais recentes para evitar recriar o mapa WebGL
  const stateRef = useRef({
    cargoDados,
    cargo,
    turno,
    metrica,
    candidatoFoco,
    candPorNumero,
    municipiosMeta,
    onSelecionarMunicipio,
    onSelecionarLocal,
  });
  stateRef.current = {
    cargoDados,
    cargo,
    turno,
    metrica,
    candidatoFoco,
    candPorNumero,
    municipiosMeta,
    onSelecionarMunicipio,
    onSelecionarLocal,
  };

  // Inicializa o MapLibre uma única vez
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    maplibregl.setWorkerUrl(new URL('./maplibre-gl-worker.mjs', window.location.href).href);

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        name: 'Atlas Eleitoral RJ 2026',
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '© OpenStreetMap · TSE 2026 · IBGE',
          },
          municipios: {
            type: 'geojson',
            data: malha,
          },
          locais: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
        },
        layers: [
          {
            id: 'fundo-papel',
            type: 'background',
            paint: { 'background-color': '#E3E9EC' },
          },
          {
            id: 'basemap-sutil',
            type: 'raster',
            source: 'osm',
            paint: {
              'raster-opacity': 0.42,
              'raster-saturation': -1,
              'raster-brightness-min': 0.28,
              'raster-contrast': -0.1,
            },
          },
          {
            id: 'municipios-fill',
            type: 'fill',
            source: 'municipios',
            paint: {
              'fill-color': '#CBD5D1',
              'fill-opacity': 0.88,
            },
          },
          {
            id: 'municipios-borda',
            type: 'line',
            source: 'municipios',
            paint: {
              'line-color': '#FFFFFF',
              'line-width': ['interpolate', ['linear'], ['zoom'], 6.5, 0.7, 10, 1.4],
              'line-opacity': 0.92,
            },
          },
          {
            id: 'municipios-hover',
            type: 'line',
            source: 'municipios',
            filter: ['==', ['get', 'cod_ibge'], ''],
            paint: {
              'line-color': '#141918',
              'line-width': 2.2,
            },
          },
          {
            id: 'municipios-selecionado',
            type: 'line',
            source: 'municipios',
            filter: ['==', ['get', 'cod_ibge'], ''],
            paint: {
              'line-color': '#141918',
              'line-width': 3,
            },
          },
          {
            id: 'locais-pontos',
            type: 'circle',
            source: 'locais',
            layout: { visibility: 'none' },
            paint: {
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                7,
                ['interpolate', ['linear'], ['get', 'ap'], 200, 1.8, 12000, 4.5],
                11,
                ['interpolate', ['linear'], ['get', 'ap'], 200, 3.5, 12000, 9.5],
                14,
                ['interpolate', ['linear'], ['get', 'ap'], 200, 5.5, 12000, 14],
              ],
              'circle-color': '#1B4F9C',
              'circle-opacity': 0.86,
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 7, 0.4, 11, 1.1],
            },
          },
          {
            id: 'local-selecionado-anel',
            type: 'circle',
            source: 'locais',
            filter: ['==', ['get', 'id'], ''],
            layout: { visibility: 'none' },
            paint: {
              'circle-radius': 11,
              'circle-color': 'rgba(20, 25, 24, 0.12)',
              'circle-stroke-color': '#141918',
              'circle-stroke-width': 2.5,
            },
          },
        ],
      },
      bounds: BOUNDS_RJ,
      fitBoundsOptions: { padding: { top: 68, bottom: 72, left: 24, right: 24 } },
      minZoom: 6.2,
      maxZoom: 16,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
      mapaProntoRef.current = true;
      setZoomAtual(map.getZoom());
    });

    map.on('zoomend', () => {
      setZoomAtual(map.getZoom());
    });

    // Hover em municípios
    map.on('mousemove', 'municipios-fill', (e: maplibregl.MapLayerMouseEvent) => {
      // Se passou sobre um ponto de escola visível, prioriza o tooltip da escola
      const pontos = map.queryRenderedFeatures(e.point, { layers: ['locais-pontos'] });
      if (pontos.length > 0) return;

      const feat = e.features?.[0];
      if (!feat?.properties) return;
      const ibge = String(feat.properties.cod_ibge);
      map.getCanvas().style.cursor = 'pointer';
      map.setFilter('municipios-hover', ['==', ['get', 'cod_ibge'], ibge]);

      const st = stateRef.current;
      const meta = st.municipiosMeta[ibge];
      const res = st.cargoDados.municipios[String(st.turno)]?.[ibge];
      if (!meta || !res) return;

      const venc = st.candPorNumero.get(res.vencedor);
      const linhas: TooltipInfo['linhas'] = [];

      if (st.metrica === 'swing' && st.cargoDados.swing?.[ibge]) {
        const sw = st.cargoDados.swing[ibge];
        linhas.push({
          rotulo: 'Lula (13) 1º→2º',
          valor: formatarPp(sw.delta_13_pp, true),
          cor: '#EF4444',
        });
        linhas.push({
          rotulo: 'Flávio B. (22) 1º→2º',
          valor: formatarPp(sw.delta_22_pp, true),
          cor: '#60A5FA',
        });
        linhas.push({
          rotulo: 'Balanço líquido',
          valor: formatarPp(sw.swing_liquido_pp, true),
        });
      } else if (st.metrica === 'candidato' && st.candidatoFoco) {
        const votosC = res.votos[String(st.candidatoFoco.numero)] ?? 0;
        const pctC = res.validos > 0 ? (votosC * 100) / res.validos : 0;
        linhas.push({
          rotulo: `${st.candidatoFoco.nome} (${st.candidatoFoco.partido})`,
          valor: `${formatarPct(pctC)} (${formatarNumero(votosC)})`,
        });
        linhas.push({
          rotulo: 'Líder local',
          valor: `${venc?.nome ?? res.vencedor} (${formatarPct(res.pct_vencedor)})`,
        });
      } else if (st.metrica === 'abstencao') {
        linhas.push({ rotulo: 'Abstenção', valor: formatarPct(res.abst_pct) });
        linhas.push({ rotulo: 'Ausentes', valor: formatarNumero(res.abst) });
        linhas.push({ rotulo: 'Aptos', valor: formatarNumero(res.aptos) });
      } else if (st.metrica === 'brancos_nulos') {
        linhas.push({ rotulo: 'Brancos + Nulos', valor: formatarPct(res.bn_pct) });
        linhas.push({ rotulo: 'Brancos', valor: formatarNumero(res.brancos) });
        linhas.push({ rotulo: 'Nulos', valor: formatarNumero(res.nulos) });
      } else {
        linhas.push({
          rotulo: venc ? `${venc.nome} (${venc.partido})` : `Nº ${res.vencedor}`,
          valor: formatarPct(res.pct_vencedor),
        });
        linhas.push({ rotulo: 'Margem s/ 2º', valor: formatarPp(res.margem_pp, true) });
        linhas.push({ rotulo: 'Votos válidos', valor: formatarNumero(res.validos) });
      }

      setTooltip({
        x: e.point.x,
        y: e.point.y,
        tipo: 'municipio',
        titulo: meta.nome,
        subtitulo: `${meta.mesorregiao} · Pop. ${formatarNumero(meta.populacao_2022)}`,
        linhas,
      });
    });

    map.on('mouseleave', 'municipios-fill', () => {
      map.getCanvas().style.cursor = '';
      map.setFilter('municipios-hover', ['==', ['get', 'cod_ibge'], '']);
      setTooltip(null);
    });

    // Hover em locais de votação (escolas)
    map.on('mousemove', 'locais-pontos', (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat?.properties) return;
      map.getCanvas().style.cursor = 'pointer';
      const p = feat.properties;
      const st = stateRef.current;

      const pref =
        st.cargo === 'presidente'
          ? st.turno === 2
            ? 'p2'
            : 'p1'
          : st.cargo === 'governador'
            ? 'g'
            : 's';
      const vencNum = Number(p[`${pref}_w`] ?? 0);
      const vencCand = st.candPorNumero.get(vencNum);
      const pct = Number(p[`${pref}_p`] ?? 0);
      const margem = Number(p[`${pref}_m`] ?? 0);

      const linhas: TooltipInfo['linhas'] = [
        {
          rotulo: vencCand ? `${vencCand.nome} (${vencCand.partido})` : `Líder nº ${vencNum}`,
          valor: formatarPct(pct),
        },
        { rotulo: 'Margem', valor: formatarPp(margem, true) },
        { rotulo: 'Eleitores aptos', valor: `${formatarNumero(Number(p.ap))} (${p.sc} seç.)` },
      ];
      if (st.metrica === 'swing' && st.cargo === 'presidente') {
        linhas.unshift({ rotulo: 'Swing 1º→2º', valor: formatarPp(Number(p.sw ?? 0), true) });
      }

      setTooltip({
        x: e.point.x,
        y: e.point.y,
        tipo: 'local',
        titulo: String(p.nm),
        subtitulo: `${p.br} · ${p.mun} · Zona ${p.z}`,
        linhas,
      });
    });

    map.on('mouseleave', 'locais-pontos', () => {
      map.getCanvas().style.cursor = '';
      setTooltip(null);
    });

    // Clique em escola
    map.on('click', 'locais-pontos', (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat?.properties) return;
      const ibge = String(feat.properties.ibge);
      const lid = String(feat.properties.id);
      stateRef.current.onSelecionarLocal(ibge, lid);
    });

    // Clique em município
    map.on('click', 'municipios-fill', (e: maplibregl.MapLayerMouseEvent) => {
      const pontos = map.queryRenderedFeatures(e.point, { layers: ['locais-pontos'] });
      if (pontos.length > 0) return;
      const feat = e.features?.[0];
      if (!feat?.properties) return;
      const ibge = String(feat.properties.cod_ibge);
      stateRef.current.onSelecionarMunicipio(ibge);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      mapaProntoRef.current = false;
    };
  }, [malha]);

  // Atualiza dados GeoJSON dos 5.058 locais quando carregarem
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !locaisGeo) return;
    const aplicar = () => {
      const src = map.getSource('locais') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(locaisGeo);
    };
    if (map.isStyleLoaded()) aplicar();
    else map.once('load', aplicar);
  }, [locaisGeo]);

  // Atualiza cores dos 92 municípios e das 5.058 escolas quando estado muda
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const aplicarEstilos = () => {
      if (!map.getLayer('municipios-fill')) return;

      // Expressão match para cor dos 92 municípios
      const matchArgs: unknown[] = ['match', ['get', 'cod_ibge']];
      for (const [ibge, cor] of Object.entries(coresMunicipios)) {
        matchArgs.push(ibge, cor);
      }
      matchArgs.push('#CBD5D1');
      map.setPaintProperty(
        'municipios-fill',
        'fill-color',
        matchArgs as maplibregl.ExpressionSpecification,
      );
      map.setPaintProperty('municipios-fill', 'fill-opacity', escolasVisiveis ? 0.34 : 0.88);

      // Visibilidade e cor dos locais de votação (escolas)
      const temCamadaEscolas =
        escolasVisiveis &&
        (cargo === 'presidente' || cargo === 'governador' || cargo === 'senador');
      map.setLayoutProperty('locais-pontos', 'visibility', temCamadaEscolas ? 'visible' : 'none');
      map.setLayoutProperty(
        'local-selecionado-anel',
        'visibility',
        temCamadaEscolas && localSelecionado ? 'visible' : 'none',
      );

      if (temCamadaEscolas) {
        if (metrica === 'swing' && cargo === 'presidente') {
          map.setPaintProperty('locais-pontos', 'circle-color', [
            'interpolate',
            ['linear'],
            ['get', 'sw'],
            -12,
            '#1B4F9C',
            0,
            '#CBD5D1',
            12,
            '#C62828',
          ]);
        } else if (metrica === 'abstencao' && cargo === 'presidente') {
          const campo = turno === 2 ? 'p2_ab' : 'p1_ab';
          map.setPaintProperty('locais-pontos', 'circle-color', [
            'interpolate',
            ['linear'],
            ['get', campo],
            12,
            '#D8E8EB',
            35,
            '#0F4C5C',
          ]);
        } else {
          const campoW =
            cargo === 'presidente'
              ? turno === 2
                ? 'p2_w'
                : 'p1_w'
              : cargo === 'governador'
                ? 'g_w'
                : 's_w';
          const exprLoc: unknown[] = ['match', ['get', campoW]];
          for (const c of cargoDados.candidatos.slice(0, 12)) {
            exprLoc.push(c.numero, c.cor);
          }
          exprLoc.push('#64748B');
          map.setPaintProperty(
            'locais-pontos',
            'circle-color',
            exprLoc as maplibregl.ExpressionSpecification,
          );
        }
      }
    };

    if (map.isStyleLoaded()) aplicarEstilos();
    else map.once('load', aplicarEstilos);
  }, [coresMunicipios, escolasVisiveis, cargo, turno, metrica, cargoDados.candidatos, localSelecionado]);

  // Destaque do município selecionado + flyTo suave
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const aplicarFoco = () => {
      if (!map.getLayer('municipios-selecionado')) return;
      map.setFilter('municipios-selecionado', [
        '==',
        ['get', 'cod_ibge'],
        municipioSelecionado ?? '',
      ]);

      const duracao = prefereMovimentoReduzido() ? 0 : 650;
      if (localSelecionado) {
        map.setFilter('local-selecionado-anel', ['==', ['get', 'id'], localSelecionado.id]);
        map.flyTo({
          center: [localSelecionado.lon, localSelecionado.lat],
          zoom: Math.max(map.getZoom(), 13.5),
          duration: duracao,
        });
      } else if (municipioSelecionado && municipiosMeta[municipioSelecionado]) {
        map.setFilter('local-selecionado-anel', ['==', ['get', 'id'], '']);
        const m = municipiosMeta[municipioSelecionado];
        const zoomAlvo = m.cod_ibge === '3304557' ? 10.6 : 10.4;
        map.flyTo({
          center: [m.lon, m.lat],
          zoom: zoomAlvo,
          duration: duracao,
        });
      } else {
        map.setFilter('local-selecionado-anel', ['==', ['get', 'id'], '']);
        map.fitBounds(BOUNDS_RJ, {
          padding: { top: 68, bottom: 72, left: 24, right: 24 },
          duration: duracao,
        });
      }
    };

    if (map.isStyleLoaded()) aplicarFoco();
    else map.once('load', aplicarFoco);
  }, [municipioSelecionado, localSelecionado, municipiosMeta]);

  // Hover sincronizado vindo da tabela ou gráfico de dispersão
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded() || !map.getLayer('municipios-hover')) return;
    map.setFilter('municipios-hover', ['==', ['get', 'cod_ibge'], municipioHoverExterno ?? '']);
  }, [municipioHoverExterno]);

  // Resultados de busca (municípios + escolas do município ativo)
  const resultadosBusca = useMemo(() => {
    const q = buscaTexto.trim().toLowerCase();
    if (!q) return [];
    const itens: Array<{
      tipo: 'municipio' | 'local';
      id: string;
      ibge: string;
      titulo: string;
      sub: string;
    }> = [];

    for (const m of Object.values(municipiosMeta)) {
      if (m.nome.toLowerCase().includes(q) || m.mesorregiao.toLowerCase().includes(q)) {
        itens.push({
          tipo: 'municipio',
          id: m.cod_ibge,
          ibge: m.cod_ibge,
          titulo: m.nome,
          sub: `${m.mesorregiao} · Município`,
        });
      }
    }

    if (drilldownMunicipio) {
      for (const loc of drilldownMunicipio.locais) {
        if (
          loc.nome.toLowerCase().includes(q) ||
          loc.bairro.toLowerCase().includes(q)
        ) {
          itens.push({
            tipo: 'local',
            id: loc.id,
            ibge: drilldownMunicipio.cod_ibge,
            titulo: loc.nome,
            sub: `${loc.bairro} · Zona ${loc.zona}`,
          });
        }
        if (itens.length >= 14) break;
      }
    }

    return itens.slice(0, 12);
  }, [buscaTexto, municipiosMeta, drilldownMunicipio]);

  const municipioAtualMeta = municipioSelecionado ? municipiosMeta[municipioSelecionado] : null;
  const suporteEscolasCargo =
    cargo === 'presidente' || cargo === 'governador' || cargo === 'senador';

  return (
    <section className="coluna-mapa" aria-label="Mapa eleitoral interativo do Rio de Janeiro">
      <div ref={containerRef} className="mapa-canvas" />

      {/* Busca e controles de camada */}
      <div className="mapa-topo-overlay">
        <div className="mapa-busca-box">
          <div className="mapa-busca-input-wrap">
            <Search size={14} color="var(--texto-sec)" aria-hidden="true" />
            <input
              type="text"
              className="mapa-busca-input"
              aria-label="Buscar município, bairro ou local de votação"
              placeholder={
                municipioAtualMeta
                  ? `Buscar escola ou bairro em ${municipioAtualMeta.nome}...`
                  : 'Buscar município do RJ (ex: Niterói, Campos)...'
              }
              value={buscaTexto}
              onFocus={() => setBuscaAberta(true)}
              onChange={(e) => {
                setBuscaTexto(e.target.value);
                setBuscaAberta(true);
              }}
            />
            {buscaTexto && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setBuscaTexto('');
                  setBuscaAberta(false);
                }}
                style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 2 }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {buscaAberta && resultadosBusca.length > 0 && (
            <ul className="mapa-busca-lista" role="listbox">
              {resultadosBusca.map((item) => (
                <li key={`${item.tipo}-${item.id}`}>
                  <button
                    type="button"
                    className="mapa-busca-item"
                    onClick={() => {
                      if (item.tipo === 'municipio') {
                        onSelecionarMunicipio(item.ibge);
                      } else {
                        onSelecionarLocal(item.ibge, item.id);
                      }
                      setBuscaTexto('');
                      setBuscaAberta(false);
                    }}
                  >
                    <span>{item.titulo}</span>
                    <span className="mapa-busca-sub">{item.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mapa-chips-overlay">
          {suporteEscolasCargo && (
            <button
              type="button"
              className="btn-mapa"
              aria-pressed={escolasVisiveis}
              onClick={() => setMostrarEscolasForcado((v) => !v)}
              title="Exibir pontos georreferenciados dos 5.058 locais de votação do TSE"
            >
              <Layers size={13} aria-hidden="true" />
              <span>Locais de votação ({locaisGeo ? formatarNumero(locaisGeo.features.length) : '…'})</span>
            </button>
          )}

          {municipioSelecionado && (
            <button
              type="button"
              className="btn-mapa"
              onClick={() => onSelecionarMunicipio(null)}
            >
              <Crosshair size={13} aria-hidden="true" />
              <span>Ver estado</span>
            </button>
          )}
        </div>
      </div>

      {/* Breadcrumb geográfico */}
      <nav className="mapa-breadcrumb" aria-label="Navegação territorial">
        {municipioAtualMeta ? (
          <>
            <button
              type="button"
              className="breadcrumb-link"
              onClick={() => onSelecionarMunicipio(null)}
            >
              Estado do RJ
            </button>
            <span aria-hidden="true">/</span>
            {localSelecionado ? (
              <>
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => onSelecionarMunicipio(municipioAtualMeta.cod_ibge)}
                >
                  {municipioAtualMeta.nome}
                </button>
                <span aria-hidden="true">/</span>
                <span className="breadcrumb-atual">{localSelecionado.nome}</span>
              </>
            ) : (
              <span className="breadcrumb-atual">{municipioAtualMeta.nome}</span>
            )}
          </>
        ) : (
          <span className="breadcrumb-atual">
            Estado do Rio de Janeiro · 92 municípios
            {escolasVisiveis && suporteEscolasCargo ? ' · camada de escolas ativa' : ''}
          </span>
        )}
      </nav>

      {/* Legenda cartográfica */}
      <div className="mapa-legenda" aria-label="Legenda cartográfica">
        {metrica === 'vencedor' && (
          <>
            <p className="legenda-titulo">Vencedor e intensidade da margem de vitória</p>
            <div className="legenda-partidos">
              {partidosVencedores.map(({ cand, qtd }) => (
                <span key={cand.numero} className="legenda-partido-item">
                  <span className="legenda-swatch" style={{ backgroundColor: cand.cor }} />
                  <span>
                    {cand.nome} ({qtd} {pluralizar(qtd, 'mun.', 'muns.')})
                  </span>
                </span>
              ))}
            </div>
            <div
              className="legenda-gradiente"
              style={{
                background:
                  'linear-gradient(90deg, rgba(27,79,156,0.22) 0%, rgba(27,79,156,0.55) 45%, rgba(27,79,156,1) 100%)',
              }}
            />
            <div className="legenda-escala-labels num">
              <span>Disputado (&lt;5 p.p.)</span>
              <span>25 p.p.</span>
              <span>Dominante (50+ p.p.)</span>
            </div>
          </>
        )}

        {metrica === 'candidato' && candidatoFoco && (
          <>
            <p className="legenda-titulo">
              Reduto eleitoral: {candidatoFoco.nome} ({candidatoFoco.partido})
            </p>
            <div
              className="legenda-gradiente"
              style={{
                background: `linear-gradient(90deg, ${corPorConcentracao(candidatoFoco.cor, 0, faixaEscala.max)} 0%, ${candidatoFoco.cor} 100%)`,
              }}
            />
            <div className="legenda-escala-labels num">
              <span>{formatarPct(faixaEscala.min)}</span>
              <span>% dos votos válidos</span>
              <span>{formatarPct(faixaEscala.max)}</span>
            </div>
          </>
        )}

        {metrica === 'swing' && (
          <>
            <p className="legenda-titulo">Migração líquida 1º → 2º turno (Presidente)</p>
            <div
              className="legenda-gradiente"
              style={{
                background: 'linear-gradient(90deg, #1B4F9C 0%, #E2E6E4 50%, #C62828 100%)',
              }}
            />
            <div className="legenda-escala-labels num">
              <span>Flávio B. (+12 p.p.)</span>
              <span>Neutro</span>
              <span>Lula (+12 p.p.)</span>
            </div>
          </>
        )}

        {metrica === 'abstencao' && (
          <>
            <p className="legenda-titulo">Taxa de abstenção (% do eleitorado apto)</p>
            <div
              className="legenda-gradiente"
              style={{ background: 'linear-gradient(90deg, #D8E8EB 0%, #0F4C5C 100%)' }}
            />
            <div className="legenda-escala-labels num">
              <span>{formatarPct(faixaEscala.min)}</span>
              <span>Média RJ</span>
              <span>{formatarPct(faixaEscala.max)}</span>
            </div>
          </>
        )}

        {metrica === 'brancos_nulos' && (
          <>
            <p className="legenda-titulo">Votos brancos e nulos (% do comparecimento)</p>
            <div
              className="legenda-gradiente"
              style={{ background: 'linear-gradient(90deg, #EDE4F5 0%, #6B21A8 100%)' }}
            />
            <div className="legenda-escala-labels num">
              <span>{formatarPct(faixaEscala.min)}</span>
              <span>Votos não válidos</span>
              <span>{formatarPct(faixaEscala.max)}</span>
            </div>
          </>
        )}

        <div className="legenda-fonte">
          Fonte: TSE Dados Abertos (2026) · Malha Municipal IBGE (UF 33) · Zoom {zoomAtual.toFixed(1)}×
        </div>
      </div>

      {/* Tooltip de hover */}
      {tooltip && (
        <div
          className="mapa-tooltip"
          style={{
            left: Math.min(tooltip.x + 14, (containerRef.current?.clientWidth ?? 600) - 240),
            top: Math.max(12, tooltip.y - 12),
          }}
        >
          <div className="tooltip-titulo">{tooltip.titulo}</div>
          <div className="tooltip-sub">{tooltip.subtitulo}</div>
          {tooltip.linhas.map((l) => (
            <div key={l.rotulo} className="tooltip-linha">
              <span style={{ color: l.cor ?? '#E2E8F0' }}>{l.rotulo}</span>
              <strong className="num">{l.valor}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
