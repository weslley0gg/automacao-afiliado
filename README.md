# Automação de Divulgação de Afiliados no WhatsApp

Sistema local em Node.js para cadastrar, formatar, agendar e divulgar ofertas de afiliados (**Mercado Livre, Shopee, Magazine Luiza e Amazon**) em grupos do WhatsApp.

> **AVISO IMPORTANTE SOBRE RISCO DE BANIMENTO**
> Esta ferramenta usa conexão não oficial com o WhatsApp Web (`baileys`). O uso automatizado viola os Termos de Serviço do WhatsApp e **pode resultar em banimento do número**.
> - **Use um número secundário** (não use seu número pessoal ou comercial principal).
> - Comece com **poucos grupos** e **intervalos generosos** (padrão: 30 min entre posts, 15–45s de atraso aleatório entre grupos, limite diário por grupo).
> - Divulgue **apenas em grupos onde você é administrador ou tem permissão explícita**.
> - Para a fila automática continuar enviando, **mantenha o computador ligado** (ou rode o sistema em um VPS).

---

## Requisitos

- **Node.js 22.5+** (testado no Node 26 — usa `node:sqlite` nativo, sem compilação).

## Instalação e primeiro uso

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie o arquivo de exemplo de variáveis de ambiente:
   ```bash
   copy .env.example .env
   ```
   Edite `.env` se quiser definir `OWNER_NUMBERS` (números autorizados a enviar comandos pelo WhatsApp) ou seus IDs iniciais de afiliado.
3. Inicie o sistema:
   ```bash
   npm start
   ```
4. Abra o painel no navegador em **http://127.0.0.1:3000**.
5. No celular, abra **WhatsApp → Aparelhos conectados → Conectar aparelho** e escaneie o QR Code exibido no painel (ou no terminal).
6. Vá na aba **Grupos**, clique em **Sincronizar grupos** e marque os grupos onde deseja divulgar.

---

## Como obter seus IDs de afiliado

Tudo funciona mesmo sem configurar credenciais: se você colar um link que já é de afiliado, ele é mantido **intacto**; se faltar algum dado na raspagem, o produto é salvo como rascunho para você ajustar manualmente.

- **Amazon (`AMAZON_TAG`)**: no painel da [Amazon Associados](https://associados.amazon.com.br/), copie sua *Tracking ID / ID de associado* (ex.: `sualoja-20`).
- **Mercado Livre (`ML_MATT_TOOL` e `ML_MATT_WORD`)**: a forma mais confiável é gerar o link curto `/sec/...` no portal de Afiliados do Mercado Livre e colá-lo direto (ele será mantido intacto). Opcionalmente, você pode preencher `matt_tool` e `matt_word` (parâmetros de rastreamento da sua conta).
- **Magazine Luiza (`MAGALU_STORE`)**: nome da sua loja no **Magazine Você** (ex.: se sua loja é `magazinevoce.com.br/magazinesualoja`, informe `sualoja`).
- **Shopee (`SHOPEE_APP_ID` e `SHOPEE_SECRET`)**: no portal [Shopee Affiliate Open API](https://affiliate.shopee.com.br/), gere suas credenciais de API (App ID e Secret). Sem elas, você ainda pode colar links da Shopee e preencher título/preço manualmente.

---

## Formas de operação

### 1. Painel Web (`http://127.0.0.1:3000`)
- **Início**: status do WhatsApp, QR Code, contadores e produtos recentes.
- **Novo produto**: cole o link, revise/edite título, preço, preço antigo, cupom, observação e imagem, veja a prévia em tempo real e clique em **Enviar agora**, **Pôr na fila** ou **Agendar**.
- **Fila**: acompanhe posts pendentes/enviados e cancele pendentes.
- **Grupos**: sincronize e habilite/desabilite grupos.
- **Ofertas**: busque ofertas na Shopee por palavra-chave e envie ou enfileire com 1 clique.
- **Importar CSV**: envie ou cole uma planilha CSV.
- **Configurações**: IDs de afiliado, template da mensagem, janela de horário, intervalos, limites diários e busca automática.

### 2. Comandos pelo próprio WhatsApp
Envie mensagens no chat **"Conversar comigo"** (o chat do próprio número conectado) ou a partir de um número listado em `OWNER_NUMBERS` no `.env`. O bot nunca responde em grupos.

- Enviar um **link** → busca os dados e responde com a prévia + ID do produto.
- `!agora ID` → envia imediatamente para os grupos habilitados.
- `!fila ID` → adiciona ao próximo horário livre da fila.
- `!agendar ID HH:MM [dd/mm]` → agenda para um horário específico.
- `!titulo ID Novo título` → altera o título do produto.
- `!preco ID 99,90` → altera o preço do produto.
- `!fila` → lista os posts pendentes.
- `!grupos` → lista os grupos habilitados.
- `!cancelar POSTID` → cancela um post pendente.
- `!ajuda` → lista os comandos.

### 3. Importação via CSV
Veja o arquivo [exemplo-produtos.csv](exemplo-produtos.csv). Separador `,` ou `;` detectado automaticamente.
Colunas: `link` (obrigatório), `titulo`, `preco`, `preco_antigo`, `imagem`, `cupom`, `obs`, `quando` (vazio = fila, `agora`, ou `dd/mm/aaaa HH:MM`).

### 4. Linha de comando (CLI)
Com o servidor rodando (`npm start`), em outro terminal:
```bash
npm run cli -- status
npm run cli -- grupos
npm run cli -- fila
npm run cli -- add "https://www.amazon.com.br/dp/..." --fila
npm run cli -- add "https://www.mercadolivre.com.br/sec/..." --agora
npm run cli -- add "https://..." --agendar "25/12/2026 18:30"
npm run cli -- import exemplo-produtos.csv
```

---

## Busca automática de ofertas

Atualmente implementada **apenas para a Shopee** via GraphQL da Shopee Affiliate Open API (`productOfferV2`).
- **Por que só Shopee?** Amazon PA-API exige vendas qualificadas para liberar acesso, Mercado Livre restringiu endpoints públicos de busca e Magazine Luiza não oferece API aberta de catálogo para afiliados.
- A arquitetura em `src/deals/` é plugável: novos provedores podem ser adicionados seguindo a interface `{ id, name, available(settings), search({ keyword, limit }) }`.
- O modo automático vem **desligado por padrão**; ative na aba **Configurações** definindo palavras-chave, desconto mínimo e máximo de ofertas por dia.

---

## Testes

```bash
npm test
```
