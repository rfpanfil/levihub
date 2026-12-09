<div align="center">
  <h1>🎸 LeviHub</h1>
  <p><strong>Sistema Inteligente para Gestão de Ministérios de Louvor</strong></p>

  [![Cloudflare Workers](https://img.shields.io/badge/Edge-Cloudflare_Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://levihub.rfpanfil.workers.dev)
  [![Python FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
  [![React Vite PWA](https://img.shields.io/badge/Frontend-React_Vite_PWA-61DAFB?style=for-the-badge&logo=react)](https://react.dev/)
  [![Turso LibSQL](https://img.shields.io/badge/Database-Turso_LibSQL-4FF8D2?style=for-the-badge&logo=turso&logoColor=black)](https://turso.tech/)
</div>

<br/>

> **🔗 Acesse a aplicação ao vivo:** [https://levihub.rfpanfil.workers.dev](https://levihub.rfpanfil.workers.dev)  
> **🛡️ Espelho de backup (Vercel):** [https://levihub.vercel.app](https://levihub.vercel.app)  
> *(Para avaliar a aplicação rapidamente, clique em **"Entrar como Visitante"** na tela de login — Transpositor e Levi Roboto público liberados)*

O **LeviHub** é uma aplicação Full-Stack **PWA Offline-First** desenvolvida para resolver as complexidades da organização de ministérios de louvor. O sistema automatiza a geração de escalas de voluntários, organiza repertórios e planejamentos mensais (com exportação pronta para WhatsApp), oferece busca inteligente via **Levi Roboto** e traz um **transpositor nativo de acordes e cifras (`.txt` e `.docx`)** rodando 100% no navegador.

---

## 🏗️ Arquitetura de Produção & Failover Automático

A aplicação opera em arquitetura unificada sob **uma única URL** (`https://levihub.rfpanfil.workers.dev`), garantindo mesma origem (*first-party cookies*, zero preflight CORS e compatibilidade total com Safari/iOS):

```text
                Usuário acessa: https://levihub.rfpanfil.workers.dev
                                         │
                              ┌──────────▼──────────┐
                              │  Cloudflare Worker  │
                              └──────────┬──────────┘
                                         │
               ┌─────────────────────────┴─────────────────────────┐
               │ 1. Primário 24/7 (timeout curto)                  │ 2. Failover automático
               ▼                                                   ▼
   ┌───────────────────────┐                       ┌───────────────────────────────┐
   │     Orange Pi RV      │                       │  Rotas de API  ──► Render     │
   │  (riscv64 + systemd)  │                       ├───────────────────────────────┤
   │  Tailscale Funnel     │                       │  Frontend PWA  ──► Vercel     │
   │  FastAPI + dist/ SPA  │                       └───────────────┬───────────────┘
   └───────────┬───────────┘                                       │
               └──────────────────► Turso (LibSQL) ◄───────────────┘
                         (mesmo banco + mesmo SECRET_KEY)
```

- **Primário (24/7):** **Orange Pi RV (`riscv64`)** executando o backend FastAPI + servindo o bundle estático PWA (`frontend/dist`) via **Tailscale Funnel**, com auto-atualização via `systemd` timer a cada 5 minutos (`deploy/orangepi/`).
- **Backup Automático (Failover):** Caso o Orange Pi fique indisponível, o **Cloudflare Worker** (`deploy/cloudflare-worker/worker.js`) redireciona automaticamente as rotas de API para o **Render** e as rotas de frontend para a **Vercel**, mantendo os mesmos dados (Turso) e sessões ativas sem deslogar ninguém.
- **CI/CD Integrado:** Cada push na `main` atualiza automaticamente Vercel e Render, compila o bundle PWA no GitHub Actions (`.github/workflows/build-frontend-dist.yml` → branch `frontend-dist`) e é sincronizado automaticamente pelo Orange Pi sem precisar de Node.js na placa `riscv64`.

---

## 🚀 Principais Recursos e Desafios Técnicos

### 1. Algoritmo Inteligente de Geração de Escalas
Gerar escalas resolve um problema de satisfação de restrições (*Constraint Satisfaction Problem — CSP*):
- **Cruzamento de Dados:** Combina funções de cada membro, regras de acúmulo permitido/obrigatório, disponibilidades, metas mensais e exclusão de datas sem culto.
- **Edição Incremental sem Perder Otimização:** Permite adicionar/remover funções esquecidas ou substituir membros diretamente na escala já gerada, reordenar linhas via drag-and-drop (desktop e mobile touch) e exportar a matriz completa em PNG em alta resolução (`html2canvas`).

### 2. Transposição 100% Local de Acordes, Cifras e `.docx`
- **Processamento Instantâneo Offline:** Sequências, cifras coladas, arquivos `.txt` e arquivos Microsoft Word (`.docx`) são transpostos diretamente no navegador ([musicLogic.js](frontend/src/utils/musicLogic.js) e [docxTranspose.js](frontend/src/utils/docxTranspose.js) com `JSZip`).
- **Preservação de Layout Word:** Abre o XML interno do `.docx` (`word/document.xml`), unifica runs fragmentados pelo corretor ortográfico e transpõe acordes preservando 100% das fontes, cores, negritos, tabelas e desenhos (`<w:drawing>`).

### 3. PWA & Modo Offline-First (Somente Leitura)
- **Instalável no Celular e PC:** `vite-plugin-pwa` com Service Worker (`autoUpdate`) para abrir o app mesmo sem internet.
- **Espelho Local em IndexedDB:** Sincroniza automaticamente (com cooldown inteligente de 60 min) escalas, repertório completo com cifras, planejamentos, equipe e catálogo do **Levi Roboto** — permitindo consultas, buscas e sorteios instantâneos offline.
- **Zero Conflito de Escrita:** Sem internet, tentativas de alteração são bloqueadas de forma segura com aviso claro, evitando sobrescritas entre membros da equipe.

### 4. Segurança em Camadas
- Autenticação JWT (`HS256`) em cookies `HttpOnly` + `Secure` + `bcrypt`.
- Proteção de borda (`X-Edge-Secret` validado em tempo constante via `hmac.compare_digest`), bloqueando acesso direto ao túnel do Orange Pi fora do Cloudflare Worker.
- Rate limiting (`slowapi`) por IP real autenticado pela borda (`CF-Connecting-IP`), headers defensivos (`HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store` em rotas autenticadas) e fail-fast de segredos em produção.

---

## 🛠️ Stack Tecnológico

### Frontend
- **Framework:** React 19 + Vite + `vite-plugin-pwa`
- **Estilização:** Vanilla CSS (Mobile-First, Design Tokens, Glassmorphism UI)
- **Estado, Cache e Offline:** Context API, React Query, IndexedDB (`offlineCache.js`, `offlineRoboto.js`)
- **Utilitários:** `JSZip` (transposição nativa `.docx`), `Mammoth.js`, `HTML2Canvas` (exportação PNG), `Framer Motion`, `Lucide React`

### Backend
- **Framework:** Python + FastAPI + Uvicorn (assíncrono)
- **Banco de Dados:** Turso (LibSQL na nuvem)
- **Uploads & Integrações:** Cloudinary (imagens), Pandas + OpenPyXL (importação/edição Excel), `python-docx`, Google Apps Script / Resend / SMTP (e-mails), Google Sheets (`gspread`)
- **Segurança:** PyJWT, `bcrypt`, `slowapi`, CORS com whitelist explícita

### Infraestrutura & DevOps
- **Edge & Failover:** Cloudflare Workers (`deploy/cloudflare-worker/worker.js`)
- **Servidor Primário:** Orange Pi RV (`riscv64`, Debian Sid, `systemd`, Tailscale Funnel)
- **Backup Cloud:** Vercel (Frontend) + Render (API)
- **CI/CD & Containers:** GitHub Actions (`.github/workflows/build-frontend-dist.yml`), Dependabot, Docker (`docker-compose.yml`)

---

## ⚙️ Como Executar Localmente

### Pré-requisitos
- Node.js v20+
- Python 3.10+
- Docker e Docker Compose *(opcional)*

### Rodando com Docker

```bash
git clone https://github.com/rfpanfil/levihub.git
cd levihub
docker-compose up --build
```
> Frontend em `http://localhost:5173` e API em `http://localhost:8000`.

### Rodando Manualmente

**Backend (Terminal 1 — na raiz do repositório):**
```bash
python -m venv venv
source venv/bin/activate  # (No Windows: venv\Scripts\activate)
pip install -r requirements.txt
uvicorn api.main:app --reload
```

**Frontend (Terminal 2):**
```bash
cd frontend
npm install
npm run dev
```

---

<div align="center">
  <i>Desenvolvido com dedicação e propósito. Código aberto para estudo e avaliação técnica.</i><br/>
  <b>Desenvolvido por <a href="https://github.com/rfpanfil">Rafael Panfil</a></b>
</div>
