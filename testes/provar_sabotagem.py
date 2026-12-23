"""Prova negativa: confirma que a verificação falha ao corromper um total oficial."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import testar_dashboard

sys.stdout.reconfigure(encoding="utf-8")

AUD_PATH = Path(__file__).resolve().parent.parent / "app" / "dist" / "dados" / "auditoria.json"
original = AUD_PATH.read_bytes()

try:
    dados = json.loads(original.decode("utf-8"))
    dados["reconciliacao"][0]["diferenca_total"] = 42
    AUD_PATH.write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")

    try:
        testar_dashboard.conferir_dados_em_disco()
    except AssertionError as exc:
        print(f"[OK] Sabotagem capturada pelo teste como esperado: {exc}")
    else:
        raise RuntimeError("ERRO: o teste NÃO pegou a diferença sabotada!")
finally:
    AUD_PATH.write_bytes(original)

# Voto anulado de volta à cidade (o defeito corrigido em 23/12/2026)
RES_PATH = AUD_PATH.with_name("resumo_cargos.json")
original = RES_PATH.read_bytes()
try:
    dados = json.loads(original.decode("utf-8"))
    dados["cargos"]["dep_federal"]["municipios"]["1"]["3303203"]["vencedor"] = 4544
    RES_PATH.write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")
    try:
        testar_dashboard.conferir_dados_em_disco()
    except AssertionError as exc:
        print(f"[OK] Sabotagem capturada pelo teste como esperado: {exc}")
    else:
        raise RuntimeError("ERRO: o teste NÃO pegou o voto anulado!")
finally:
    RES_PATH.write_bytes(original)

# Reconfirma passando após restaurar
testar_dashboard.conferir_dados_em_disco()
print("[OK] Restaurado e verificado novamente com sucesso.")
