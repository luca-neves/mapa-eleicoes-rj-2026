"""Suíte automatizada de verificação do Atlas Eleitoral RJ 2026.

Confere:
1. Integridade dos artefatos de dados (auditoria.json, resumo_cargos.json, 92 municípios, 5.058 locais).
2. Renderização real do build `app/dist` no Chrome via Playwright (servido do disco via route).
3. Interações: troca de cargo, Migração 1º->2º turno, drill-down de município/bairros/escolas,
   aba Socioeconomia IBGE (SVG), modal de Auditoria TSE e layout mobile 390x844.
4. Captura PNG de cada estado para inspeção visual.
"""

from __future__ import annotations

import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")

RAIZ = Path(__file__).resolve().parent.parent
DIST = RAIZ / "app" / "dist"
CAPTURAS = RAIZ / "testes" / "capturas"
CAPTURAS.mkdir(parents=True, exist_ok=True)
# Arraial do Cabo tem 3 escolas sem coordenada; Nova Iguaçu, um local com voto que não está no cadastro de locais.
COM_ESCOLA_FORA_DO_MAPA = {"Arraial do Cabo", "Nova Iguaçu"}


def conferir_dados_em_disco() -> tuple[dict, dict]:
    aud = json.loads((DIST / "dados" / "auditoria.json").read_text(encoding="utf-8"))
    res = json.loads((DIST / "dados" / "resumo_cargos.json").read_text(encoding="utf-8"))

    assert aud["total_municipios"] == 92, f"Esperado 92 municípios, veio {aud['total_municipios']}"
    assert aud["locais_geocodificados_validos"] >= 5000, "Poucos locais geocodificados"
    for r in aud["reconciliacao"]:
        assert r["status"] == "OK", f"Reconciliação falhou: {r}"
        assert r["diferenca_total"] == 0, f"Diferença não-zero em {r['cargo_id']} T{r['turno']}: {r['diferenca_total']}"

    assert len(res["municipios_meta"]) == 92, "resumo_cargos sem 92 municípios"
    muns_dir = list((DIST / "dados" / "municipios").glob("*.json"))
    assert len(muns_dir) == 92, f"Esperados 92 arquivos de drill-down, encontrados {len(muns_dir)}"
    print(f"[OK] Dados em disco validados: 92 municípios, {aud['locais_geocodificados_validos']} locais, 0 diferença em 6 reconciliações.")
    conferir_anulados(res)
    return aud, res


def conferir_anulados(res: dict) -> None:
    """Candidato com voto anulado não pode aparecer como votado em cidade, bairro ou escola."""
    lista = json.loads((RAIZ / "pipeline" / "anulados_deputados.json").read_text(encoding="utf-8"))
    anulados = {"dep_federal_t1": set(lista["deputado federal"]), "dep_estadual_t1": set(lista["deputado estadual"])}
    for cargo, dados in res["cargos"].items():
        for turno in dados["municipios"]:
            anulados.setdefault(f"{cargo}_t{turno}", {c["numero"] for c in dados["candidatos"] if c["anulado"]})
            for cod, m in dados["municipios"][turno].items():
                assert not {m["vencedor"], m["segundo"]} & anulados[f"{cargo}_t{turno}"], f"Anulado entre os mais votados: {cargo} {cod}"
    conferidos = 0
    for arq in (DIST / "dados" / "municipios").glob("*.json"):
        mun = json.loads(arq.read_text(encoding="utf-8"))
        comparecimento: dict[str, int] = {}
        for tipo in ("locais", "bairros"):
            for lugar in mun[tipo]:
                for chave, r in lugar["resultados"].items():
                    assert not {r["w"], *map(int, r["top"])} & anulados[chave], f"Anulado em {arq.name} {tipo} {chave}"
                    if tipo == "locais":
                        comparecimento[chave] = comparecimento.get(chave, 0) + r["c"]
                    conferidos += 1
        for chave, total in comparecimento.items():
            cargo, turno = chave.rsplit("_t", 1)
            oficial = res["cargos"][cargo]["municipios"][turno][mun["cod_ibge"]]["comp"]
            certo = total < oficial if mun["nome"] in COM_ESCOLA_FORA_DO_MAPA else total == oficial
            assert certo, f"Comparecimento das escolas de {mun['nome']} {chave}: {total} de {oficial}"
    print(f"[OK] Nenhum voto anulado entre os votados em {conferidos} resultados de escola e bairro.")


def montar_rota_disco(page):
    def handler(route):
        url = route.request.url
        if not url.startswith("http://localhost:4173/"):
            route.continue_()
            return
        parsed = urlparse(url)
        rel = parsed.path.lstrip("/") or "index.html"
        arq = DIST / rel
        if not arq.exists() or not arq.is_file():
            route.fulfill(status=404, body="Not found")
            return
        mime, _ = mimetypes.guess_type(str(arq))
        if arq.suffix in (".geojson", ".json"):
            mime = "application/json; charset=utf-8"
        elif arq.suffix in (".js", ".mjs"):
            mime = "application/javascript; charset=utf-8"
        elif arq.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif arq.suffix == ".html":
            mime = "text/html; charset=utf-8"
        route.fulfill(status=200, content_type=mime or "application/octet-stream", body=arq.read_bytes())

    page.route("http://localhost:4173/**", handler)


def rodar_testes() -> None:
    aud, res = conferir_dados_em_disco()
    erros_console: list[str] = []
    erros_pagina: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)

        # 1) Desktop 1440x900 (e 1920x945)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
        page = ctx.new_page()
        page.on("console", lambda msg: erros_console.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: erros_pagina.append(str(err)))
        montar_rota_disco(page)

        page.goto("http://localhost:4173/", wait_until="domcontentloaded")
        page.wait_for_selector(".painel-titulo", timeout=15000)
        page.wait_for_selector("canvas.maplibregl-canvas", timeout=15000)
        page.wait_for_timeout(1500)

        # Verifica canvas WebGL e números oficiais de Governador
        canvas_box = page.locator("canvas.maplibregl-canvas").bounding_box()
        assert canvas_box and canvas_box["width"] > 500 and canvas_box["height"] > 500, f"Canvas pequeno: {canvas_box}"

        texto_painel = page.locator(".coluna-painel").text_content() or ""
        gov_lider = res["cargos"]["governador"]["candidatos"][0]
        assert gov_lider["nome"] in texto_painel, f"Candidato líder '{gov_lider['nome']}' não apareceu no painel"
        assert "50,9%" in texto_painel or "50,88%" in texto_painel, "Percentual oficial do líder de Governador não confere"

        # Checa tabular-nums nos KPIs e ausência de overflow horizontal
        metricas_layout = page.evaluate("""() => {
            const kpi = document.querySelector('.kpi-valor');
            const fvn = kpi ? getComputedStyle(kpi).fontVariantNumeric : '';
            return {
                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
                fvn,
                larguraApp: document.querySelector('.app-shell')?.getBoundingClientRect().width || 0,
            };
        }""")
        assert not metricas_layout["docOverflow"], f"Overflow horizontal no desktop: {metricas_layout}"
        assert "tabular-nums" in metricas_layout["fvn"], f"KPI sem tabular-nums: {metricas_layout['fvn']}"
        assert metricas_layout["larguraApp"] >= 1400, f"Bancada não ocupou a largura: {metricas_layout}"

        page.screenshot(path=str(CAPTURAS / "01_governador_desktop.png"))
        print("[OK] 01_governador_desktop.png capturada e conferida.")

        # 2) Trocar para Presidente -> Migração 1º->2º + aba Migração 1º->2º
        page.get_by_role("button", name="Presidente", exact=True).click()
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Migração 1º→2º", exact=True).click()
        page.get_by_role("tab", name="Migração 1º→2º").click()
        page.wait_for_timeout(800)
        texto_swing = page.locator(".coluna-painel").text_content() or ""
        assert "Flavio Bolsonaro" in texto_swing and "Lula" in texto_swing, "Candidatos de Presidente não apareceram"
        assert "Maiores avanços de Lula" in texto_swing, "Aba de migração não renderizou"
        page.screenshot(path=str(CAPTURAS / "02_presidente_swing.png"))
        print("[OK] 02_presidente_swing.png capturada e conferida.")

        # 3) Aba Socioeconomia IBGE (SVG scatter + mesorregiões)
        page.get_by_role("tab", name="Socioeconomia IBGE").click()
        page.wait_for_timeout(500)
        circulos_svg = page.locator(".grafico-box svg circle").count()
        assert circulos_svg == 92, f"Esperados 92 círculos no gráfico de dispersão, encontrados {circulos_svg}"
        page.screenshot(path=str(CAPTURAS / "03_socioeconomia_ibge.png"))
        print(f"[OK] 03_socioeconomia_ibge.png capturada ({circulos_svg} municípios no SVG).")

        # 4) Drill-down: voltar para Governador, buscar "Rio de Janeiro", ativar Escolas e abrir aba Escolas
        page.get_by_role("button", name="Governador", exact=True).click()
        page.wait_for_timeout(200)
        page.get_by_role("tab", name="Municípios (92)").click()
        page.wait_for_timeout(300)
        page.locator("table tbody tr", has_text="Rio de Janeiro").first.click()
        page.wait_for_timeout(900)
        page.get_by_role("button", name="Escolas (").click()
        page.wait_for_timeout(500)
        # Garante camada de escolas ligada no mapa
        btn_locais = page.locator(".btn-mapa", has_text="Locais de votação")
        if btn_locais.get_attribute("aria-pressed") != "true":
            btn_locais.click()
        page.wait_for_timeout(900)
        # Clica na primeira escola da tabela para focar no nível escola
        page.locator(".aba-conteudo table tbody tr").first.click()
        page.wait_for_timeout(700)
        titulo_escola = page.locator(".painel-titulo").text_content() or ""
        assert titulo_escola and titulo_escola != "Rio de Janeiro", f"Não entrou no nível escola: {titulo_escola}"
        page.screenshot(path=str(CAPTURAS / "04_drilldown_escola.png"))
        print(f"[OK] 04_drilldown_escola.png capturada (escola: {titulo_escola}).")

        # Deputado: a cidade em que um candidato anulado aparecia na frente
        page.get_by_role("button", name="Dep. Federal", exact=True).click()
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Ver estado").first.click()
        page.wait_for_timeout(400)
        page.get_by_role("tab", name="Municípios (92)").click()
        linha = page.locator("table tbody tr", has_text="Nilópolis").first
        assert "Luizinho" in (linha.text_content() or ""), f"Nilópolis: {linha.text_content()}"
        page.screenshot(path=str(CAPTURAS / "07_deputado_municipios.png"))
        print("[OK] Deputado Federal: Nilópolis sem o candidato anulado na frente.")

        # 5) Abrir Modal de Auditoria TSE
        page.get_by_role("button", name="Auditoria TSE").click()
        page.wait_for_timeout(400)
        assert page.locator("dialog.modal-auditoria[open]").is_visible(), "Modal de auditoria não abriu"
        texto_modal = page.locator("dialog.modal-auditoria").text_content() or ""
        assert "99,94%" in texto_modal and "0 diferença" in texto_modal, "Dados de auditoria ausentes no modal"
        page.screenshot(path=str(CAPTURAS / "05_modal_auditoria.png"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(250)
        assert not page.locator("dialog.modal-auditoria").is_visible(), "Esc não fechou o modal"
        print("[OK] 05_modal_auditoria.png capturada e Esc fechou corretamente.")

        ctx.close()

        # 6) Mobile 390x844
        ctx_mob = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
        )
        page_mob = ctx_mob.new_page()
        page_mob.on("pageerror", lambda err: erros_pagina.append(str(err)))
        montar_rota_disco(page_mob)
        page_mob.goto("http://localhost:4173/", wait_until="domcontentloaded")
        page_mob.wait_for_selector(".painel-titulo", timeout=15000)
        page_mob.wait_for_timeout(1200)
        mob_overflow = page_mob.evaluate(
            "() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2"
        )
        assert not mob_overflow, "Overflow horizontal detectado no mobile 390x844!"
        page_mob.screenshot(path=str(CAPTURAS / "06_mobile_390.png"))
        print("[OK] 06_mobile_390.png capturada (zero overflow horizontal).")
        ctx_mob.close()

        browser.close()

    # Filtra apenas erros reais de app (ignora eventual erro de rede de tile externo Carto/Fonts se bloqueado)
    erros_criticos = [e for e in erros_console if "cartocdn" not in e.lower() and "fonts.g" not in e.lower()]
    assert not erros_pagina, f"Erros de runtime JS: {erros_pagina}"
    assert not erros_criticos, f"Erros de console críticos: {erros_criticos}"
    print("\nTODOS OS TESTES PASSARAM SEM ERROS!")


if __name__ == "__main__":
    rodar_testes()
