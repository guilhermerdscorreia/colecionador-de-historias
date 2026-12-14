# Guia de Publicação, Cadastro e Automação — Colecionador de Histórias

Este guia mostra o passo a passo completo para **cadastrar seus primeiros livros**, **colocar o site no ar de graça** (sem precisar instalar Git, Node ou Python), **pedir aprovação nos programas de afiliados** e **ligar as automações** que já estão prontas no projeto.

---

## Como o sistema funciona

1. **No seu computador (`abrir-painel.bat`):** você cadastra, edita e confere os livros em modo rascunho. Nada vai para o ar antes da hora.
2. **Publicação em 1 clique:** no próprio painel você clica em **Publicar agora**. O painel grava `data/ofertas.json` e `data/config.json` direto no seu repositório do GitHub, e o site público atualiza sozinho em 1 a 3 minutos.
3. **Automação na nuvem (GitHub Actions):** a cada **6 horas**, um robô gratuito do GitHub roda sozinho para atualizar o mapa do site (`sitemap.xml`), ocultar ofertas monitoradas que esgotaram ou ficaram sem confirmação por mais de 72 horas, atualizar preços via API oficial (como Mercado Livre) e postar as melhores promoções no seu canal do Telegram.

---

## Etapa 1 — Cadastrar os primeiros livros (no seu computador)

Antes de publicar e pedir entrada na Amazon, Mercado Livre e Shopee, o ideal é cadastrar **de 25 a 35 ofertas reais** (com preços conferidos na hora), bem distribuídas entre os gêneros.

1. Abra a pasta do projeto:
   `C:\Users\Guilherme\.gemini\antigravity\scratch\colecionador-de-historias`
2. Dê dois cliques em **`abrir-painel.bat`**.
   * Uma janela preta ficará aberta (é o servidor local) e o navegador abrirá o painel em `http://localhost:8080/admin.html`.
   * *Dica:* para ver como a vitrine está ficando para os visitantes, abra `http://localhost:8080/index.html` em outra aba (ou dê dois cliques em `abrir-site.bat`).
3. **Para cadastrar vários livros rápido (recomendado):**
   * Vá em **1. Cadastro rápido (ISBN)**.
   * Cole uma lista de códigos ISBN-13 ou ISBN-10 (um por linha — você acha o ISBN nos detalhes de qualquer livro na Amazon) e clique em **Buscar dados**.
   * O painel preenche título, autor, editora e capa sozinho.
   * Em cada linha, escolha o **Gênero**, a **Loja**, digite o **Preço atual** e o **Preço de capa** (para aparecer a faixa de desconto) e clique em **Adicionar linhas preenchidas às ofertas**.
   * *Observação:* para livros na Amazon, se você deixar o campo de link vazio, o site monta automaticamente o link direto do produto (`/dp/ASIN`) a partir do ISBN. Se preferir um anúncio específico (ou se for Shopee/Mercado Livre), cole o link da página do produto.
4. **Preencha seus dados em "Configurações do site" (no final do painel):**
   * **E-mail de contato** e **Responsável (nome ou razão social):** aparecem automaticamente nas páginas *Quem somos* e *Política de Privacidade*.
   * **Canal do WhatsApp / Telegram / Instagram:** se já tiver criado seus canais, cole os links (eles ativam os botões da home).
   * **Endereço do site:** coloque o endereço que vai usar (ex.: `https://colecionadordelivros.com.br` ou o endereço gratuito do GitHub Pages).
   * Clique em **Salvar configurações**.

> **Importante:** o arquivo `data/ofertas.json` já está limpo (`[]`), sem aqueles livros de exemplo com preços inventados. Nunca publique exemplos falsos — o próprio painel bloqueia a publicação se detectar algum item marcado como exemplo.

---

## Etapa 2 — Colocar o site no ar de graça (GitHub Pages)

Você não precisa pagar hospedagem nem instalar programas extras.

### 2.1. Criar o repositório no GitHub
1. Crie uma conta gratuita em [github.com](https://github.com) (ou entre na sua).
2. Clique no botão **`+`** (canto superior direito) → **New repository**.
3. Preencha:
   * **Repository name:** por exemplo, `colecionador-de-historias`
   * **Visibility:** selecione **Public** (necessário para o GitHub Pages gratuito).
   * **Marque a opção `Add a README file`** (obrigatório para o GitHub iniciar o branch `main`).
4. Clique em **Create repository**.

### 2.2. Criar o seu Token de acesso (só uma vez)
Esse código permite enviar o site e publicar ofertas direto pelo painel:

1. No GitHub, clique na sua foto (canto superior direito) → **Settings**.
2. Role até o fim do menu esquerdo e clique em **Developer settings**.
3. Clique em **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
4. Configure:
   * **Token name:** `Painel Colecionador`
   * **Expiration:** escolha `90 days` ou `Custom` (até 1 ano; quando vencer, basta gerar outro).
   * **Repository access:** marque **Only select repositories** e selecione o repositório `colecionador-de-historias`.
   * Abra **Permissions** → **Repository permissions** e altere **duas** permissões:
     * **Contents:** mude para **`Read and write`**
     * **Workflows:** mude para **`Read and write`**
5. Role até o final, clique em **Generate token** e **copie o código gerado** (começa com `github_pat_...`). Guarde-o em local seguro — ele nunca deve ser compartilhado.

### 2.3. Enviar todos os arquivos do projeto (1 clique)
1. Na pasta do projeto no seu computador, dê dois cliques em **`enviar-projeto-github.bat`**.
2. Quando ele pedir:
   * Digite seu repositório no formato `seu-usuario/colecionador-de-historias` e aperte **Enter**.
   * Cole o **Token** (botão direito na janela) e aperte **Enter**.
3. Em poucos segundos ele enviará todos os arquivos do site e os robôs de automação em um único pacote.

### 2.4. Ativar o GitHub Pages
1. Abra a página do seu repositório no GitHub e clique na aba **Settings** (do repositório).
2. No menu esquerdo, clique em **Pages**.
3. Em **Build and deployment → Source**, troque de *Deploy from a branch* para **GitHub Actions**.
4. Vá na aba **Actions** (no topo do repositório):
   * Se aparecer um botão verde pedindo para habilitar workflows, clique nele.
   * Clique em **Publicar site** (no menu esquerdo) → **Run workflow** → **Run workflow**. *(Só precisa fazer isso nesta primeira vez; depois ele roda sozinho a cada publicação!)*
5. Aguarde 1 a 2 minutos até ficar com um ícone verde. O endereço público do seu site aparecerá logo ali (ex.: `https://seu-usuario.github.io/colecionador-de-historias/`).

### 2.5. Enviar as ofertas que você cadastrou no painel
1. Com o painel aberto (`abrir-painel.bat`), role até a seção **2. Publicar**.
2. Preencha:
   * **Repositório:** `seu-usuario/colecionador-de-historias`
   * **Branch:** `main`
   * **Token de acesso do GitHub:** cole o seu `github_pat_...` (ele fica salvo apenas no navegador do seu computador).
3. Clique em **Publicar agora**.
4. Pronto! Sempre que cadastrar novos livros, confirmar preços ou mudar configurações no futuro, basta abrir `abrir-painel.bat` e clicar em **Publicar agora**.

---

## Etapa 3 — Usar um domínio próprio `.com.br` (opcional, recomendado)

Se quiser um endereço profissional (como `colecionadordelivros.com.br` ou `estantedehistorias.com.br`):

1. Registre o domínio escolhido no [registro.br](https://registro.br) (custa cerca de 40 reais por ano).
2. No painel do Registro.br, entre no seu domínio → **Configurar Zona DNS** (modo avançado) e adicione:
   * Quatro entradas do tipo **`A`** (deixe o nome em branco) apontando para os IPs do GitHub Pages:
     * `185.199.108.153`
     * `185.199.109.153`
     * `185.199.110.153`
     * `185.199.111.153`
   * Uma entrada do tipo **`CNAME`** com nome `www` apontando para `seu-usuario.github.io`
3. No GitHub do projeto, vá em **Settings → Pages → Custom domain**, digite `colecionadordelivros.com.br` (o seu domínio) e clique em **Save**.
4. Após alguns minutos (até o DNS propagar e o certificado emitir), marque a caixa **Enforce HTTPS**.
5. Crie um arquivo chamado **`CNAME`** (exatamente assim, maiúsculo e sem `.txt`) dentro da pasta do projeto contendo apenas uma linha com o seu domínio (`colecionadordelivros.com.br`) e rode `enviar-projeto-github.bat` uma vez — isso garante que o GitHub nunca perca a configuração do domínio.
6. No painel (`abrir-painel.bat`), atualize **Endereço do site** em *Configurações* para `https://seu-dominio.com.br`, salve e clique em **Publicar agora**.

---

## Etapa 4 — Cadastrar nos programas de afiliados e ligar suas comissões

Com o site publicado, páginas legais preenchidas (*Quem somos*, *Transparência*, *Privacidade*), os 3 guias no ar e ~30 ofertas reais cadastradas:

1. **Inscreva-se gratuitamente nos programas:**
   * **Amazon Associados:** [associados.amazon.com.br](https://associados.amazon.com.br) *(informe a URL do site e dos seus canais públicos; lembre-se de atingir 3 vendas qualificadas em 180 dias e nunca comprar pelo próprio link)*.
   * **Mercado Livre Afiliados:** procure por *Programa de Afiliados Mercado Livre* logado na sua conta.
   * **Shopee Afiliados:** [affiliate.shopee.com.br](https://affiliate.shopee.com.br).
2. **Ative seus códigos no site em segundos:**
   * Abra `abrir-painel.bat` → vá em **Configurações do site**:
     * Em **Tag de afiliado Amazon**, digite sua tag (ex.: `colecionador-20`).
     * Em **Mercado Livre: matt_tool** e **matt_word**, preencha os parâmetros da sua conta de afiliado do Mercado Livre (ou cole links afiliados gerados direto no campo *Link de afiliado* de cada oferta).
   * Clique em **Salvar configurações** e depois em **Publicar agora**.
   * **Todos os links da Amazon no site inteiro** passarão imediatamente a levar a sua tag de comissão — inclusive os livros que você cadastrou antes de ser aprovado!
   * Para ofertas da **Shopee**, gere o link de afiliado no painel/app da Shopee e cole no campo **Link de afiliado** da oferta.

---

## Etapa 5 — Como usar e ativar as automações (já prontas)

O workflow `.github/workflows/atualizar.yml` já está configurado para rodar na nuvem **a cada 6 horas** (e você também pode disparar manualmente no GitHub em *Actions → Atualizar ofertas → Run workflow*).

Sem configurar nada extra, ele já:
* Regera o **`sitemap.xml`** e o **`robots.txt`** com todas as ofertas ativas para o Google encontrar seus livros.
* Oculta automaticamente do site público qualquer oferta marcada com *"Deixar a automação atualizar o preço"* que fique mais de **72 horas** sem confirmação de preço.

Quando você quiser ativar cada integração automática, basta adicionar as chaves secretas no GitHub (sem mexer em uma linha de código):

### A) Onde guardar chaves secretas no GitHub
No seu repositório no GitHub, vá em:
**Settings → Secrets and variables → Actions → New repository secret**

### B) Postagem automática no Canal do Telegram
Para o robô divulgar sozinho as melhores promoções do site no seu canal:
1. Crie um **Canal público** no Telegram (ex.: `@garimpodelivros`).
2. No Telegram, abra conversa com o **`@BotFather`** (verificado com selo azul) e envie `/newbot`. Escolha um nome e um `@` terminado em `bot`, e copie o **HTTP API Token** que ele entregar.
3. Entre nas configurações do seu Canal → **Administradores** → **Adicionar administrador** → procure pelo seu bot e dê permissão de **Postar mensagens**.
4. Lá nos *Secrets* do GitHub (item A acima), crie dois segredos:
   * `TELEGRAM_BOT_TOKEN` → cole o token do `@BotFather`
   * `TELEGRAM_CHAT_ID` → digite o `@` do seu canal (ex.: `@garimpodelivros`)
5. **Pronto!** A cada 6 horas o script `automacao/postar-telegram.ps1` publica até 5 ofertas com **30% ou mais de desconto** (já com o seu link de afiliado) e guarda em `data/postados.json` para não repetir o mesmo livro por 72 horas.
   * *Quer ajustar o desconto mínimo ou a quantidade de posts?* Basta editar os números no topo de `data/catalogo.json`.

### C) Atualização automática de preços no Mercado Livre
1. Acesse [developers.mercadolivre.com.br](https://developers.mercadolivre.com.br), crie uma aplicação gratuita e copie o **App ID (Client ID)** e a **Secret Key (Client Secret)**.
2. Nos *Secrets* do GitHub (item A), crie:
   * `ML_CLIENT_ID` → seu App ID
   * `ML_CLIENT_SECRET` → sua Secret Key
3. Ao cadastrar uma oferta do Mercado Livre no painel, marque **"Deixar a automação atualizar o preço"** e informe de onde o robô deve ler o preço:
   * **Melhor opção:** o código do **catálogo** do livro. Abra a página do livro no Mercado Livre; se o endereço tiver `/p/MLB12345678`, copie esse `MLB12345678` para o campo **ID no Mercado Livre** (ou use esse endereço como link da oferta).
   * O código de um anúncio avulso (`MLB-1234567890` no endereço) também é aceito, mas a API do Mercado Livre costuma recusar a consulta de anúncios de outros vendedores. Se isso acontecer, o registro da automação (aba *Actions*) avisa e o preço desse livro precisa ser conferido à mão.
   * O robô atualiza o preço, registra o menor preço histórico e oculta o livro se não houver mais anúncios ativos.

### D) Como proceder com preços da Amazon (importante para não ser banido)
* A Amazon encerrou a antiga PA-API 5.0 e **proíbe terminantemente o uso de *scraping*** (robôs raspando páginas da loja). Usar *scrapers* na Amazon leva ao encerramento da conta de Associado e perda das comissões.
* A única API oficial atual da Amazon é a **Creators API**, que exige que a sua conta tenha pelo menos **10 vendas qualificadas nos últimos 30 dias** para liberar credenciais.
* **O que fazer agora (Fase inicial):**
  * Ao cadastrar livros da Amazon no painel, **deixe desmarcada** a caixinha *"Deixar a automação atualizar o preço"*.
  * De 2 em 2 ou 3 em 3 dias, abra `abrir-painel.bat`: as ofertas com preço antigo aparecem destacadas em **amarelo**. Basta conferir na loja e clicar no botão **"Preço confirmado"** (1 clique) ou editar o valor, e clicar em **Publicar agora**.
* **O que fazer no futuro (quando liberar a Creators API):**
  * Toda a estrutura de dados (`asin`, `monitorar`, `menorPreco`, `expirado`) e o encaixe `Get-PrecoAmazon` dentro de `automacao/providers.ps1` já estão prontos esperando apenas as credenciais OAuth da Creators API.

---

## Resumo dos arquivos principais na sua pasta

* `abrir-painel.bat` — abre o painel administrativo no seu computador para cadastrar livros e publicar.
* `abrir-site.bat` — abre o site localmente para você testar como visitante.
* `enviar-projeto-github.bat` — envia toda a estrutura do projeto ao GitHub na primeira configuração.
* `data/ofertas.json` — lista pública de ofertas (gravada automaticamente pelo botão *Publicar agora*).
* `data/config.json` — configurações públicas do site, canais e tags de afiliado.
* `data/catalogo.json` — regras da automação (desconto mínimo para postar no Telegram, limite de horas, etc.).
* `automacao/` — scripts em PowerShell que rodam tanto localmente quanto na nuvem do GitHub.
* `.github/workflows/` — robôs gratuitos do GitHub que publicam o site (`publicar.yml`) e atualizam ofertas/Telegram a cada 6 horas (`atualizar.yml`).
