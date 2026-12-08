import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarraTopo } from './components/BarraTopo';
import { MapaRJ } from './components/MapaRJ';
import { ModalAuditoria } from './components/ModalAuditoria';
import { PainelAnalitico } from './components/PainelAnalitico';
import type {
  AuditoriaPayload,
  CandidatoMeta,
  CargoId,
  LocalDrilldown,
  MetricaMapa,
  MunicipioDrilldown,
  ResumoCargosPayload,
} from './types/dados';

export function App() {
  const [resumo, setResumo] = useState<ResumoCargosPayload | null>(null);
  const [malha, setMalha] = useState<GeoJSON.FeatureCollection | null>(null);
  const [locaisGeo, setLocaisGeo] = useState<GeoJSON.FeatureCollection | null>(null);
  const [auditoria, setAuditoria] = useState<AuditoriaPayload | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  // Estado analítico da bancada
  const [cargo, setCargo] = useState<CargoId>('governador');
  const [turno, setTurno] = useState<1 | 2>(1);
  const [metrica, setMetrica] = useState<MetricaMapa>('vencedor');
  const [candidatoFocoNum, setCandidatoFocoNum] = useState<number | null>(null);

  const [municipioSelecionado, setMunicipioSelecionado] = useState<string | null>(null);
  const [municipioHover, setMunicipioHover] = useState<string | null>(null);
  const [localSelecionadoId, setLocalSelecionadoId] = useState<string | null>(null);

  const [drilldownAtual, setDrilldownAtual] = useState<MunicipioDrilldown | null>(null);
  const [carregandoDrilldown, setCarregandoDrilldown] = useState(false);
  const cacheDrilldownRef = useRef<Map<string, MunicipioDrilldown>>(new Map());

  const [auditoriaAberta, setAuditoriaAberta] = useState(false);

  // Carga inicial leve (resumo + malha + auditoria) e locais WebGL em paralelo
  useEffect(() => {
    let cancelado = false;

    async function carregarBase() {
      try {
        const [rRes, rMalha, rAudit] = await Promise.all([
          fetch('./dados/resumo_cargos.json'),
          fetch('./dados/malha_rj.geojson'),
          fetch('./dados/auditoria.json'),
        ]);
        if (!rRes.ok || !rMalha.ok || !rAudit.ok) {
          throw new Error('Falha ao carregar os dados processados do TSE/IBGE.');
        }
        const [dRes, dMalha, dAudit] = await Promise.all([
          rRes.json() as Promise<ResumoCargosPayload>,
          rMalha.json() as Promise<GeoJSON.FeatureCollection>,
          rAudit.json() as Promise<AuditoriaPayload>,
        ]);
        if (cancelado) return;
        setResumo(dRes);
        setMalha(dMalha);
        setAuditoria(dAudit);

        // Carrega camada de 5.058 locais sem bloquear a primeira pintura
        const rLoc = await fetch('./dados/locais_rj.geojson');
        if (rLoc.ok && !cancelado) {
          const dLoc = (await rLoc.json()) as GeoJSON.FeatureCollection;
          if (!cancelado) setLocaisGeo(dLoc);
        }
      } catch (err) {
        if (!cancelado) {
          setErroCarga(err instanceof Error ? err.message : 'Erro desconhecido ao carregar dados.');
        }
      }
    }

    carregarBase();
    return () => {
      cancelado = true;
    };
  }, []);

  // Carrega drill-down particionado (bairros e escolas) ao selecionar um município
  useEffect(() => {
    if (!municipioSelecionado) {
      setDrilldownAtual(null);
      setLocalSelecionadoId(null);
      return;
    }

    const emCache = cacheDrilldownRef.current.get(municipioSelecionado);
    if (emCache) {
      setDrilldownAtual(emCache);
      return;
    }

    let cancelado = false;
    setCarregandoDrilldown(true);

    fetch(`./dados/municipios/${municipioSelecionado}.json`)
      .then((r) => {
        if (!r.ok) throw new Error('Falha ao abrir detalhamento municipal.');
        return r.json() as Promise<MunicipioDrilldown>;
      })
      .then((dados) => {
        if (cancelado) return;
        cacheDrilldownRef.current.set(municipioSelecionado, dados);
        setDrilldownAtual(dados);
      })
      .catch(() => {
        if (!cancelado) setDrilldownAtual(null);
      })
      .finally(() => {
        if (!cancelado) setCarregandoDrilldown(false);
      });

    return () => {
      cancelado = true;
    };
  }, [municipioSelecionado]);

  // Atalho Esc para fechar seleções em cascata
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (auditoriaAberta) {
        setAuditoriaAberta(false);
      } else if (localSelecionadoId) {
        setLocalSelecionadoId(null);
      } else if (municipioSelecionado) {
        setMunicipioSelecionado(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [auditoriaAberta, localSelecionadoId, municipioSelecionado]);

  const cargoDados = resumo ? resumo.cargos[cargo] : null;

  const candidatoFoco: CandidatoMeta | null = useMemo(() => {
    if (!cargoDados) return null;
    if (candidatoFocoNum !== null) {
      const encontrado = cargoDados.candidatos.find((c) => c.numero === candidatoFocoNum);
      if (encontrado) return encontrado;
    }
    return cargoDados.candidatos.find((c) => !c.anulado) ?? cargoDados.candidatos[0] ?? null;
  }, [cargoDados, candidatoFocoNum]);

  const localSelecionado: LocalDrilldown | null = useMemo(() => {
    if (!drilldownAtual || !localSelecionadoId) return null;
    return drilldownAtual.locais.find((l) => l.id === localSelecionadoId) ?? null;
  }, [drilldownAtual, localSelecionadoId]);

  const handleMudarCargo = useCallback((novoCargo: CargoId) => {
    setCargo(novoCargo);
    setCandidatoFocoNum(null);
    if (novoCargo !== 'presidente') {
      setTurno(1);
      setMetrica((m) => (m === 'swing' ? 'vencedor' : m));
    }
  }, []);

  const handleMudarMetrica = useCallback(
    (novaMetrica: MetricaMapa) => {
      setMetrica(novaMetrica);
      if (novaMetrica === 'candidato' && candidatoFocoNum === null && cargoDados) {
        const primeiro = cargoDados.candidatos.find((c) => !c.anulado);
        if (primeiro) setCandidatoFocoNum(primeiro.numero);
      }
    },
    [candidatoFocoNum, cargoDados],
  );

  const handleToggleCandidatoFoco = useCallback(
    (cand: CandidatoMeta) => {
      if (metrica === 'candidato' && candidatoFocoNum === cand.numero) {
        setMetrica('vencedor');
        setCandidatoFocoNum(null);
      } else {
        setCandidatoFocoNum(cand.numero);
        setMetrica('candidato');
      }
    },
    [metrica, candidatoFocoNum],
  );

  const handleSelecionarMunicipio = useCallback((codIbge: string | null) => {
    setMunicipioSelecionado(codIbge);
    setLocalSelecionadoId(null);
  }, []);

  const handleSelecionarLocal = useCallback((codIbge: string, localId: string) => {
    setMunicipioSelecionado(codIbge);
    setLocalSelecionadoId(localId);
  }, []);

  if (erroCarga) {
    return (
      <div className="estado-carregando">
        <div className="estado-vazio" style={{ maxWidth: 460 }}>
          <strong>Não foi possível carregar os dados eleitorais.</strong>
          <p style={{ margin: '8px 0 12px' }}>{erroCarga}</p>
          <button type="button" className="btn-voltar" onClick={() => window.location.reload()}>
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!resumo || !malha || !cargoDados) {
    return (
      <div className="estado-carregando">
        Carregando malha municipal do IBGE e resultados oficiais do TSE 2026...
      </div>
    );
  }

  return (
    <div className="app-shell">
      <BarraTopo
        cargo={cargo}
        turno={turno}
        metrica={metrica}
        candidatoFocoNome={candidatoFoco?.nome ?? null}
        onMudarCargo={handleMudarCargo}
        onMudarTurno={setTurno}
        onMudarMetrica={handleMudarMetrica}
        onAbrirAuditoria={() => setAuditoriaAberta(true)}
      />

      <main className="corpo-bancada">
        <MapaRJ
          malha={malha}
          locaisGeo={locaisGeo}
          municipiosMeta={resumo.municipios_meta}
          cargoDados={cargoDados}
          cargo={cargo}
          turno={turno}
          metrica={metrica}
          candidatoFoco={candidatoFoco}
          municipioSelecionado={municipioSelecionado}
          municipioHoverExterno={municipioHover}
          localSelecionado={localSelecionado}
          drilldownMunicipio={drilldownAtual}
          onSelecionarMunicipio={handleSelecionarMunicipio}
          onSelecionarLocal={handleSelecionarLocal}
        />

        <PainelAnalitico
          municipiosMeta={resumo.municipios_meta}
          cargoDados={cargoDados}
          cargo={cargo}
          turno={turno}
          metrica={metrica}
          candidatoFoco={candidatoFoco}
          municipioSelecionado={municipioSelecionado}
          localSelecionado={localSelecionado}
          drilldownMunicipio={drilldownAtual}
          carregandoDrilldown={carregandoDrilldown}
          onSelecionarMunicipio={handleSelecionarMunicipio}
          onSelecionarLocal={handleSelecionarLocal}
          onLimparLocal={() => setLocalSelecionadoId(null)}
          onHoverMunicipio={setMunicipioHover}
          onToggleCandidatoFoco={handleToggleCandidatoFoco}
        />
      </main>

      <ModalAuditoria
        aberto={auditoriaAberta}
        auditoria={auditoria}
        onFechar={() => setAuditoriaAberta(false)}
      />
    </div>
  );
}
