export type CargoId =
  | 'presidente'
  | 'governador'
  | 'senador'
  | 'dep_federal'
  | 'dep_estadual';

export type MetricaMapa =
  | 'vencedor'
  | 'candidato'
  | 'swing'
  | 'abstencao'
  | 'brancos_nulos';

export type AbaPainel = 'territorios' | 'socioeconomia' | 'comparativo';

export interface MunicipioMeta {
  cod_ibge: string;
  cod_tse: number;
  nome: string;
  mesorregiao: string;
  regiao_imediata: string;
  populacao_2022: number;
  pib_mil_2023: number;
  pib_per_capita: number;
  lon: number;
  lat: number;
}

export interface CandidatoMeta {
  numero: number;
  nome: string;
  partido: string;
  situacao: string;
  anulado: boolean;
  cor: string;
  votos_estado_t1: number;
  pct_estado_t1: number;
  votos_estado_t2: number | null;
  pct_estado_t2: number | null;
}

export interface MunicipioResultado {
  aptos: number;
  comp: number;
  abst: number;
  abst_pct: number;
  brancos: number;
  nulos: number;
  bn_pct: number;
  validos: number;
  legenda: number;
  vencedor: number;
  segundo: number;
  pct_vencedor: number;
  margem_pp: number;
  hhi: number;
  votos: Record<string, number>;
}

export interface SwingMunicipio {
  delta_13_pp: number;
  delta_22_pp: number;
  swing_liquido_pp: number;
  delta_abst_pp: number;
  delta_bn_pp: number;
  virou: boolean;
}

export interface TotalEstadoTurno {
  aptos: number;
  comp: number;
  abst: number;
  validos: number;
  validos_nom: number;
  legenda: number;
  brancos: number;
  nulos: number;
  anulados_tec: number;
}

export interface CargoDados {
  id: CargoId;
  cd_cargo: number;
  nome: string;
  turnos: number[];
  totais_estado: Record<string, TotalEstadoTurno>;
  candidatos: CandidatoMeta[];
  municipios: Record<string, Record<string, MunicipioResultado>>;
  swing: Record<string, SwingMunicipio> | null;
}

export interface ResumoCargosPayload {
  gerado_em: string;
  municipios_meta: Record<string, MunicipioMeta>;
  cargos: Record<CargoId, CargoDados>;
}

export interface ResultadoCompacto {
  w: number;
  p: number;
  m: number;
  v: number;
  /** Comparecimento da escola; os bairros não trazem. */
  c?: number;
  br?: number;
  nu?: number;
  top: Record<string, number>;
}

export interface BairroDrilldown {
  bairro: string;
  locais: number;
  aptos: number;
  resultados: Record<string, ResultadoCompacto>;
}

export interface LocalDrilldown {
  id: string;
  nome: string;
  bairro: string;
  endereco: string;
  zona: number;
  aptos: number;
  secoes: number;
  lon: number;
  lat: number;
  resultados: Record<string, ResultadoCompacto>;
}

export interface MunicipioDrilldown {
  cod_ibge: string;
  nome: string;
  mesorregiao: string;
  regiao_imediata: string;
  populacao_2022: number;
  pib_per_capita: number;
  bairros: BairroDrilldown[];
  locais: LocalDrilldown[];
}

export interface ReconciliacaoCargo {
  cargo_id: CargoId;
  cargo_nome: string;
  turno: 1 | 2;
  municipios_count: number;
  aptos_oficial: number;
  comparecimento_oficial: number;
  abstencao_oficial: number;
  brancos_oficial: number;
  nulos_oficial: number;
  validos_nominais_oficial: number;
  legenda_oficial: number;
  anulados_sub_judice: number;
  total_votos_secoes: number;
  diferenca_total: number;
  nota: string;
  status: 'OK' | 'ALERTA';
}

export interface AuditoriaPayload {
  gerado_em: string;
  eleicao: string;
  uf: 'RJ';
  total_municipios: number;
  locais_total_tse: number;
  locais_geocodificados_validos: number;
  locais_rejeitados_geo: number;
  taxa_geocodificacao_pct: number;
  reconciliacao: ReconciliacaoCargo[];
  fontes: Array<{ nome: string; arquivo: string; url: string }>;
}
