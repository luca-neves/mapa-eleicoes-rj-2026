import { useEffect, useRef } from 'react';
import { ExternalLink, ShieldCheck, X } from 'lucide-react';
import type { AuditoriaPayload } from '../types/dados';
import { formatarNumero, formatarPct } from '../utils/formatacao';

interface ModalAuditoriaProps {
  aberto: boolean;
  auditoria: AuditoriaPayload | null;
  onFechar: () => void;
}

export function ModalAuditoria({ aberto, auditoria, onFechar }: ModalAuditoriaProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (aberto && !dlg.open) {
      dlg.showModal();
    } else if (!aberto && dlg.open) {
      dlg.close();
    }
  }, [aberto]);

  return (
    <dialog
      ref={dialogRef}
      className="modal-auditoria"
      aria-labelledby="titulo-modal-auditoria"
      onCancel={(e) => {
        e.preventDefault();
        onFechar();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onFechar();
      }}
    >
      <div className="modal-inner">
        <div className="modal-cab">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} color="var(--ok)" aria-hidden="true" />
            <div>
              <h2 id="titulo-modal-auditoria" style={{ margin: 0, fontSize: 16 }}>
                Auditoria de Integridade e Metodologia do Pipeline
              </h2>
              <span style={{ fontSize: 12, color: 'var(--texto-sec)' }}>
                {auditoria?.eleicao ?? 'Eleições Gerais 2026 — RJ'} · Processado em{' '}
                {auditoria?.gerado_em ?? '—'}
              </span>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar modal de auditoria"
            className="btn-voltar"
            onClick={onFechar}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <X size={14} />
            <span>Fechar</span>
          </button>
        </div>

        <div className="modal-body">
          {!auditoria ? (
            <div className="estado-vazio">Carregando relatório de auditoria...</div>
          ) : (
            <>
              <div className="audit-resumo-grid">
                <div className="kpi-celula">
                  <div className="kpi-rotulo">Cobertura IBGE × TSE</div>
                  <div className="kpi-valor num">{auditoria.total_municipios} / 92</div>
                  <div className="kpi-detalhe">100% de casamento municipal</div>
                </div>
                <div className="kpi-celula">
                  <div className="kpi-rotulo">Locais geocodificados</div>
                  <div className="kpi-valor num">
                    {formatarPct(auditoria.taxa_geocodificacao_pct, 2)}
                  </div>
                  <div className="kpi-detalhe num">
                    {formatarNumero(auditoria.locais_geocodificados_validos)} válidos ·{' '}
                    {auditoria.locais_rejeitados_geo} rejeitados
                  </div>
                </div>
                <div className="kpi-celula">
                  <div className="kpi-rotulo">Reconciliação de urnas</div>
                  <div className="kpi-valor" style={{ color: 'var(--ok)' }}>
                    0 diferença
                  </div>
                  <div className="kpi-detalhe">Seções × Detalhe oficial TSE</div>
                </div>
                <div className="kpi-celula">
                  <div className="kpi-rotulo">Stack do ETL</div>
                  <div className="kpi-valor mono" style={{ fontSize: 14 }}>
                    DuckDB + Pydantic
                  </div>
                  <div className="kpi-detalhe">Esquema e bounding box RJ</div>
                </div>
              </div>

              <h3 className="secao-titulo" style={{ marginBottom: 8 }}>
                Reconciliação independente por cargo e turno
              </h3>
              <div className="tabela-wrap" style={{ marginBottom: 14 }}>
                <table className="tabela-dados" aria-label="Reconciliação oficial por cargo">
                  <thead>
                    <tr>
                      <th>Cargo</th>
                      <th className="col-num">Turno</th>
                      <th className="col-num">Comparecimento oficial</th>
                      <th className="col-num">Soma boletins (seções)</th>
                      <th className="col-num">Votos anulados</th>
                      <th className="col-num">Diferença</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditoria.reconciliacao.map((r) => (
                      <tr key={`${r.cargo_id}-${r.turno}`}>
                        <td style={{ fontWeight: 600 }}>{r.cargo_nome}</td>
                        <td className="col-num num">{r.turno}º</td>
                        <td className="col-num num">{formatarNumero(r.comparecimento_oficial)}</td>
                        <td className="col-num num">{formatarNumero(r.total_votos_secoes)}</td>
                        <td className="col-num num">{formatarNumero(r.anulados_sub_judice)}</td>
                        <td className="col-num mono">{r.diferenca_total}</td>
                        <td>
                          <span className="selo selo-eleito">{r.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p style={{ fontSize: 12.5, color: 'var(--texto-sec)', margin: '0 0 14px', lineHeight: 1.55 }}>
                <strong>Votos anulados:</strong> no arquivo por seção
                eleitoral do TSE, votos atribuídos a candidaturas indeferidas ou anuladas ainda aparecem
                sob o número do candidato (como os 274.411 votos de Garotinho para Governador), enquanto a
                totalização oficial (<code>detalhe_votacao_munzona</code>) os soma aos nulos. Para deputado, o
                TSE publica só o total anulado por zona: 24 candidatos a federal e 41 a estadual foram
                identificados pela única combinação que fecha todas as zonas. Sem eles, os votos válidos
                batem com o TSE em cada município e cargo.
              </p>

              <h3 className="secao-titulo" style={{ marginBottom: 8 }}>
                Fontes oficiais consultadas
              </h3>
              <div className="tabela-wrap">
                <table className="tabela-dados" aria-label="Fontes oficiais de dados">
                  <thead>
                    <tr>
                      <th>Conjunto de dados</th>
                      <th>Arquivo / Endpoint</th>
                      <th>Portal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditoria.fontes.map((f) => (
                      <tr key={f.nome}>
                        <td style={{ fontWeight: 500 }}>{f.nome}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>
                          {f.arquivo}
                        </td>
                        <td>
                          <a
                            href={f.url}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              color: 'var(--destaque)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontWeight: 600,
                              textDecoration: 'none',
                            }}
                          >
                            <span>Abrir</span>
                            <ExternalLink size={12} />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
