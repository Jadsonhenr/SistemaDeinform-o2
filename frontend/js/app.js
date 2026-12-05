"use strict";

/* =========================================================
   SERVIDORES FEDERAIS - FRONTEND
   ========================================================= */


/* =========================================================
   ELEMENTOS
   ========================================================= */

const form = document.getElementById("searchForm");

const tipoSelect = document.getElementById("tipo");
const nomeInput = document.getElementById("nome");
const cargoInput = document.getElementById("cargo");
const ufInput = document.getElementById("uf");
const orgaoInput = document.getElementById("orgao");

const similarCheckbox =
    document.getElementById("similarCheckbox");

const limitContainer =
    document.getElementById("limitContainer");

const limitInput =
    document.getElementById("limit");

const searchButton =
    document.getElementById("searchButton");

const clearButton =
    document.getElementById("clearButton");

const loading =
    document.getElementById("loading");

const resultsSection =
    document.getElementById("resultsSection");

const resultsList =
    document.getElementById("resultsList");

const resultsCount =
    document.getElementById("resultsCount");

const pagination =
    document.getElementById("pagination");

const messageArea =
    document.getElementById("messageArea");


/* =========================================================
   ESTADO
   ========================================================= */

const state = {
    page: 1,
    limit: 10,
    total: 0,
    results: [],
    filters: {}
};


/* =========================================================
   INICIALIZAÇÃO
   ========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    form.addEventListener("submit", handleSearch);

    clearButton.addEventListener("click", clearSearch);

    similarCheckbox.addEventListener(
        "change",
        handleSimilarChange
    );

});


/* =========================================================
   PESQUISA
   ========================================================= */

async function handleSearch(event) {

    event.preventDefault();

    state.page = 1;

    state.limit = Number(limitInput.value) || 10;

    state.filters = getFilters();

    await performSearch();

}


/* =========================================================
   FILTROS
   ========================================================= */

function getFilters() {
    const filters = {};

    form.querySelectorAll("[data-api-filter]").forEach((element) => {
        const value = element.value.trim();
        if (value) {
            filters[element.dataset.apiFilter] = value;
        }
    });

    const tipo = tipoSelect ? tipoSelect.value : "ativos";
    if (tipo) filters.tipo = tipo;

    const nome = nomeInput.value.trim();
    if (similarCheckbox.checked && nome) {
        filters.similar = nome;
    }

    filters.limit = state.limit;
    filters.page = state.page;

    return filters;
}

function updateFilterVisibility() {
    const tipo = tipoSelect.value;

    form.querySelectorAll("[data-situacao]").forEach((element) => {
        const deveExibir = element.dataset.situacao === tipo;
        element.classList.toggle("hidden", !deveExibir);

        if (!deveExibir) {
            element.querySelectorAll("input, select").forEach((input) => {
                input.value = "";
            });
        }
    });
}

async function performSearch() {

    setLoading(true);
    clearMessage();

    try {

        

        const controller =
            new AbortController();

        const timeout =
            setTimeout(
                () => controller.abort(),
                10000
            );

        let endpoint = "/api/servidores";
        if (state.filters.tipo === "aposentados") {
            endpoint = "/api/servidores-aposentados";
        }

        // Remove o parâmetro 'tipo' da query string para não enviar dados desnecessários na URL
        const searchParams = { ...state.filters };
        delete searchParams.tipo;

        const params = new URLSearchParams();

        Object.entries(state.filters).forEach(
            ([key, value]) => {

                if (
                    value !== undefined &&
                    value !== null &&
                    value !== ""
                ) {
                    params.set(key, value);
                }

            }
        );


        const response = await fetch(
            `${endpoint}?${params.toString()}`,
            {
                method: "GET",
                headers: {
                    "Accept": "application/json"
                },
                signal: controller.signal
            }
        );

        clearTimeout(timeout);

        const data =
            await parseResponse(response);

        const normalized =
            normalizeResponse(data);

        state.results =
            normalized.results;

        state.total =
            normalized.total;

        renderResults();

    }

    catch (error) {

        console.error(
            "Erro na consulta:",
            error
        );

        state.results = [];
        state.total = 0;

        resultsSection.classList.add("hidden");

        if (error.name === "AbortError") {

            showMessage(
                "A consulta demorou demais para responder. Tente novamente.",
                "error"
            );

        }
        else {

            showMessage(
                error.message ||
                "Não foi possível realizar a consulta.",
                "error"
            );

        }

    }

    finally {

        setLoading(false);

    }
}


/* =========================================================
   RESPOSTA HTTP
   ========================================================= */

async function parseResponse(response) {

    let data;

    try {

        data = await response.json();

    }
    catch {

        throw new Error(
            "A API retornou uma resposta inválida."
        );

    }

    if (!response.ok) {

        const message =
            data?.message ||
            data?.error ||
            `Erro HTTP ${response.status}.`;

        throw new Error(message);
    }

    return data;
}


/* =========================================================
   NORMALIZAÇÃO DA API
   ========================================================= */

function normalizeResponse(data) {

    let results = [];

    if (Array.isArray(data)) {
        results = data;
    }
    else if (Array.isArray(data.results)) {
        results = data.results;
    }
    else if (Array.isArray(data.data)) {
        results = data.data;
    }
    else if (Array.isArray(data.items)) {
        results = data.items;
    }
    else if (Array.isArray(data.servidores)) {
        results = data.servidores;
    }

    const total =
        Number(
            data.total ??
            data.count ??
            results.length
        ) || 0;

    return {
        results,
        total
    };
}


/* =========================================================
   RESULTADOS
   ========================================================= */

function renderResults() {

    resultsList.innerHTML = "";
    pagination.innerHTML = "";

    resultsSection.classList.remove("hidden");

    resultsCount.textContent =
        `${formatNumber(state.total)} ${
            state.total === 1
                ? "resultado"
                : "resultados"
        }`;

    if (state.results.length === 0) {

        resultsList.innerHTML = `
            <div class="result-card">
                <div class="result-name">
                    Nenhum servidor encontrado
                </div>

                <div class="result-value">
                    Não foram encontrados registros para
                    os critérios informados.
                </div>
            </div>
        `;

        return;
    }

    state.results.forEach(
        (server) => {

            resultsList.appendChild(
                createResultCard(server)
            );

        }
    );

    renderPagination();

}


/* =========================================================
   CARD
   ========================================================= */

function createResultCard(server) {
    const card = document.createElement("article");
    card.className = "result-card";

    const isRetired = state.filters.tipo === "aposentados";

    const value = (key) => getValue(server, [key]) || "Não informado";

    const name = value("nome");
    const cargo = value("cargo");
    const orgao = value("orgao");
    const uf = value("uf");

    const remuneration = isRetired
        ? formatCurrency(server.valor_do_rendimento_liquido)
        : formatCurrency(server.valor_da_remuneracao);

    const status = isRetired ? "Aposentado" : "Ativo";

    const summary = [
        ["Cargo / Profissão", cargo],
        ["Órgão", orgao],
        [isRetired ? "Rendimento líquido" : "Remuneração", remuneration],
        ["Situação", status]
    ];

    const details = isRetired
        ? [
            ["CPF", value("cpf")],
            ["Matrícula", value("matricula_do_servidor")],
            ["Órgão", value("nome_do_orgao")],
            ["Sigla do órgão", value("sigla_do_orgao")],
            ["Código do órgão superior", value("codigo_do_orgao_superior")],
            ["Cargo", cargo],
            ["Classe", value("classe")],
            ["Padrão", value("padrao")],
            ["Referência", value("referencia")],
            ["Nível", value("nivel")],
            ["Tipo de aposentadoria", value("tipo_de_aposentadoria")],
            ["Fundamentação da inatividade", value("fundamentacao_da_inatividade")],
            ["Nome do diploma legal", value("nome_diploma_legal")],
            ["Data registrada no campo de publicação", value("data_publicacao_do_diploma_legal")],
            ["Ocorrência de ingresso no serviço público", value("ocorrencia_de_ingresso_no_servico_publico")],
            ["Data de ingresso no serviço público", value("data_de_ocorrencia_de_ingresso_no_servico_publico")],
            ["Rendimento líquido", remuneration],
            ["UF", uf]
        ]
        : [
            ["CPF", value("cpf")],
            ["Código da carreira", value("codigo_da_carreira")],
            ["Cargo / Profissão", cargo],
            ["Estado (UF)", uf],
            ["Órgão", orgao],
            ["Mês de referência", value("mes_de_referencia")],
            ["Remuneração", remuneration]
        ];

    card.innerHTML = `
        <div class="result-name">${escapeHtml(name)}</div>

        <div class="result-grid">
            ${summary.map(([label, content]) => `
                <div class="result-item">
                    <span class="result-label">${escapeHtml(label)}</span>
                    <span class="result-value ${label === "Remuneração" || label === "Rendimento líquido" ? "result-money" : ""}">
                        ${escapeHtml(content)}
                    </span>
                </div>
            `).join("")}
        </div>

        <details class="result-details">
            <summary>Ver todos os dados do registro</summary>
            <div class="result-detail-grid">
                ${details.map(([label, content]) => `
                    <div class="result-item">
                        <span class="result-label">${escapeHtml(label)}</span>
                        <span class="result-value">${escapeHtml(content)}</span>
                    </div>
                `).join("")}
            </div>
        </details>
    `;

    return card;
}


/* =========================================================
   PAGINAÇÃO
   ========================================================= */

function renderPagination() {

    const totalPages =
        Math.ceil(
            state.total / state.limit
        );

    if (totalPages <= 1) {
        return;
    }

    const previous =
        createPageButton(
            "‹",
            state.page - 1,
            state.page === 1
        );

    pagination.appendChild(previous);

    const start =
        Math.max(
            1,
            state.page - 2
        );

    const end =
        Math.min(
            totalPages,
            state.page + 2
        );

    for (
        let page = start;
        page <= end;
        page++
    ) {

        const button =
            createPageButton(
                String(page),
                page,
                false
            );

        if (page === state.page) {
            button.classList.add("active");
        }

        pagination.appendChild(button);
    }

    const next =
        createPageButton(
            "›",
            state.page + 1,
            state.page === totalPages
        );

    pagination.appendChild(next);

    const info =
        document.createElement("span");

    info.className = "page-info";

    info.textContent =
        `Página ${state.page} de ${totalPages}`;

    pagination.appendChild(info);
}


function createPageButton(
    text,
    page,
    disabled
) {

    const button =
        document.createElement("button");

    button.type = "button";
    button.className = "page-button";

    button.textContent = text;

    button.disabled = disabled;

    button.addEventListener(
        "click",
        async () => {

            state.page = page;

            state.filters =
                getFilters();

            await performSearch();

            window.scrollTo({
                top:
                    resultsSection.offsetTop - 25,
                behavior: "smooth"
            });

        }
    );

    return button;
}


/* =========================================================
   SIMILARIDADE
   ========================================================= */

function handleSimilarChange() {

    const enabled =
        similarCheckbox.checked;

    limitContainer.classList.toggle(
        "hidden",
        !enabled
    );

}


/* =========================================================
   LIMPAR
   ========================================================= */

function clearSearch(event) {
    form.querySelectorAll("[data-api-filter]").forEach((element) => {
        element.value = "";
    });



    if (event) {
        event.preventDefault();
    }

    /*
     * Cancela qualquer estado anterior.
     */

    state.page = 1;
    state.limit = 10;
    state.total = 0;
    state.results = [];
    state.filters = {};

    /*
     * Limpa os campos.
     */
    
    tipoSelect.value = "ativos";
    updateFilterVisibility();
    nomeInput.value = "";
    cargoInput.value = "";
    ufInput.value = "";
    orgaoInput.value = "";

    similarCheckbox.checked = false;
    limitInput.value = "10";

    /*
     * Restaura a interface.
     */

    limitContainer.classList.add("hidden");

    resultsSection.classList.add("hidden");

    loading.classList.add("hidden");

    resultsList.innerHTML = "";

    pagination.innerHTML = "";

    resultsCount.textContent =
        "0 resultados";

    clearMessage();

    searchButton.disabled = false;
    clearButton.disabled = false;

    searchButton.innerHTML =
        `<span class="button-icon">⌕</span> Pesquisar`;

    /*
     * Coloca o cursor novamente no nome.
     */

    nomeInput.focus();

}


/* =========================================================
   LOADING
   ========================================================= */

function setLoading(active) {

    loading.classList.toggle(
        "hidden",
        !active
    );

    searchButton.disabled = active;

    /*
     * O botão Limpar continua disponível
     * mesmo durante a consulta.
     */

    clearButton.disabled = false;

    if (active) {

        searchButton.innerHTML =
            `<span class="spinner"></span> Pesquisando...`;

    }
    else {

        searchButton.innerHTML =
            `<span class="button-icon">⌕</span> Pesquisar`;

    }

}


/* =========================================================
   MENSAGENS
   ========================================================= */

function showMessage(
    message,
    type = "info"
) {

    messageArea.textContent = message;

    messageArea.className =
        `message ${type}`;

}


function clearMessage() {

    messageArea.textContent = "";

    messageArea.className =
        "message hidden";

}


/* =========================================================
   UTILITÁRIOS
   ========================================================= */

function getValue(
    object,
    keys
) {

    for (const key of keys) {

        if (
            object &&
            object[key] !== undefined &&
            object[key] !== null &&
            String(object[key]).trim() !== ""
        ) {

            return String(object[key]);

        }

    }

    return "";
}


function formatCurrency(value) {
    if (value === null || value === undefined || value === "") {
        return "Não informado";
    }

    let raw = String(value).trim().replace(/[R$\s]/g, "");

    if (raw.includes(",")) {
        raw = raw.replace(/\./g, "").replace(",", ".");
    }

    const number = Number(raw);

    if (!Number.isFinite(number)) {
        return String(value);
    }

    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL"
    }).format(number);
}


function formatNumber(number) {

    return new Intl.NumberFormat(
        "pt-BR"
    ).format(number);

}


function escapeHtml(value) {

    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");

}

document.addEventListener("DOMContentLoaded", () => {
    tipoSelect.addEventListener("change", updateFilterVisibility);
    updateFilterVisibility();
});
