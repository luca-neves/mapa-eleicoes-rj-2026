import { ShieldCheck } from 'lucide-react';
import type { CargoId, MetricaMapa } from '../types/dados';

interface BarraTopoProps {
  cargo: CargoId;
  turno: 1 | 2;
  metrica: MetricaMapa;
  candidatoFocoNome: string | null;
  onMudarCargo: (cargo: CargoId) => void;
  onMudarTurno: (turno: 1 | 2) => void;
  onMudarMetrica: (metrica: MetricaMapa) => void;
  onAbrirAuditoria: () => void;
}

const CARGOS_OPCOES: Array<{ id: CargoId; rotulo: string }> = [
  { id: 'presidente', rotulo: 'Presidente' },
  { id: 'governador', rotulo: 'Governador' },
  { id: 'senador', rotulo: 'Senador' },
  { id: 'dep_federal', rotulo: 'Dep. Federal' },
  { id: 'dep_estadual', rotulo: 'Dep. Estadual' },
];

export function BarraTopo({
  cargo,
  turno,
  metrica,
  candidatoFocoNome,
  onMudarCargo,
  onMudarTurno,
  onMudarMetrica,
  onAbrirAuditoria,
}: BarraTopoProps) {
  const temSegundoTurno = cargo === 'presidente';

  return (
    <header className="barra-topo">
      <div className="topo-identidade">
        <h1 className="topo-titulo">Eleições RJ 2026</h1>
        <span className="topo-sub">92 municípios · TSE + IBGE</span>
      </div>

      <div className="topo-controles">
        <div className="grupo-segmentado" role="group" aria-label="Selecionar cargo">
          {CARGOS_OPCOES.map((op) => (
            <button
              key={op.id}
              type="button"
              className="btn-seg"
              aria-pressed={cargo === op.id}
              onClick={() => onMudarCargo(op.id)}
            >
              {op.rotulo}
            </button>
          ))}
        </div>

        {temSegundoTurno && (
          <div className="grupo-segmentado" role="group" aria-label="Selecionar turno">
            <button
              type="button"
              className="btn-seg"
              aria-pressed={turno === 1 && metrica !== 'swing'}
              onClick={() => {
                onMudarTurno(1);
                if (metrica === 'swing') onMudarMetrica('vencedor');
              }}
            >
              1º Turno
            </button>
            <button
              type="button"
              className="btn-seg"
              aria-pressed={turno === 2 && metrica !== 'swing'}
              onClick={() => {
                onMudarTurno(2);
                if (metrica === 'swing') onMudarMetrica('vencedor');
              }}
            >
              2º Turno
            </button>
            <button
              type="button"
              className="btn-seg"
              aria-pressed={metrica === 'swing'}
              onClick={() => {
                onMudarTurno(2);
                onMudarMetrica('swing');
              }}
            >
              Migração 1º→2º
            </button>
          </div>
        )}

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--texto-sec)' }}>Camada</span>
          <select
            aria-label="Métrica exibida no mapa"
            className="select-controle"
            value={metrica}
            onChange={(e) => onMudarMetrica(e.target.value as MetricaMapa)}
          >
            <option value="vencedor">Vencedor e margem</option>
            <option value="candidato">
              {candidatoFocoNome ? `Reduto: ${candidatoFocoNome}` : 'Reduto de candidato'}
            </option>
            {temSegundoTurno && <option value="swing">Migração 1º → 2º turno</option>}
            <option value="abstencao">Abstenção (%)</option>
            <option value="brancos_nulos">Brancos e nulos (%)</option>
          </select>
        </label>

        <button type="button" className="btn-auditoria" onClick={onAbrirAuditoria}>
          <span className="ponto-ok" aria-hidden="true" />
          <ShieldCheck size={14} aria-hidden="true" />
          <span>Auditoria TSE</span>
        </button>
      </div>
    </header>
  );
}
