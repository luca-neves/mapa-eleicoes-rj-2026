"""Descobre quais candidatos a deputado tiveram os votos anulados.

O TSE publica os votos de cada candidato por seção e, em outro arquivo, só o TOTAL anulado por zona.
Aqui cada candidato vira uma variável 0/1 e cada zona uma equação: a escolha precisa fechar todas as
zonas sem sobra. Depois essa solução é proibida e o sistema é resolvido de novo; se ficar impossível,
ela é a única.

Rode de novo quando o TSE republicar a totalização, antes do processar_dados.py:

  uv run --no-project --with scipy --with duckdb==1.5.4 python -X utf8 pipeline/achar_anulados.py
"""
import json
from pathlib import Path

import duckdb
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import csr_matrix

ATLAS = Path(__file__).resolve().parent.parent
SAIDA = Path(__file__).with_name("anulados_deputados.json")
CARGOS = {6: "deputado federal", 7: "deputado estadual"}


def main() -> None:
    con = duckdb.connect(str(ATLAS / "dados/processados/eleicoes_rj_2026.duckdb"), read_only=True)
    detalhe = (ATLAS / "dados/brutos/extraidos/detalhe_votacao_munzona_2026_RJ.csv").as_posix()
    saida = {}
    for codigo, cargo in CARGOS.items():
        alvo = {(m, z): v for m, z, v in con.execute(f"""
            select CD_MUNICIPIO::int, NR_ZONA::int,
                   sum(QT_VOTOS_NULOS_TECNICOS::int + QT_TOTAL_VOTOS_ANULADOS::int + QT_TOTAL_VOTOS_ANUL_SUBJUD::int)
            from read_csv('{detalhe}', delim=';', encoding='latin-1', all_varchar=true)
            where CD_CARGO = '{codigo}' group by 1, 2""").fetchall()}
        votos: dict[int, dict] = {}
        for numero, m, z, v in con.execute(f"""
            select nr_votavel, cd_mun, zona, sum(votos)::bigint from votos_local
            where cd_cargo = {codigo} and nr_votavel not in (95, 96) group by 1, 2, 3""").fetchall():
            votos.setdefault(numero, {})[(m, z)] = v
        # Quem teve mais votos que o total anulado em alguma zona não pode estar na lista.
        possiveis = [n for n, d in votos.items() if all(v <= alvo.get(q, 0) for q, v in d.items())]
        linha = {q: i for i, q in enumerate(alvo)}
        tripla = [(v, linha[q], j) for j, n in enumerate(possiveis) for q, v in votos[n].items()]
        valores, linhas, colunas = zip(*tripla)
        matriz = csr_matrix((valores, (linhas, colunas)), shape=(len(alvo), len(possiveis)))
        total = np.array([float(alvo[q]) for q in alvo])
        fechar = LinearConstraint(matriz, total, total)
        opcoes = dict(integrality=np.ones(len(possiveis)), bounds=Bounds(0, 1), options={"time_limit": 60})
        r = milp(np.zeros(len(possiveis)), constraints=fechar, **opcoes)
        if r.x is None:
            raise SystemExit(f"{cargo}: sem solução ({r.message})")
        escolha = {possiveis[j] for j in range(len(possiveis)) if r.x[j] > 0.5}
        proibir = LinearConstraint(csr_matrix([[float(n in escolha) for n in possiveis]]), -np.inf, len(escolha) - 1)
        outra = milp(np.zeros(len(possiveis)), constraints=[fechar, proibir], **opcoes)
        if outra.status != 2:
            raise SystemExit(f"{cargo}: a solução não é única ou o tempo acabou ({outra.message})")
        saida[cargo] = sorted(escolha)
        print(f"{cargo}: {len(escolha)} candidatos, {sum(alvo.values()):,} votos, {len(alvo)} zonas, solução única")
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
