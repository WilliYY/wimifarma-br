# SEO automático, lixeira de produtos e animação da marca

## Escopo autorizado — 2026-09-22

O lojista solicitou descoberta automática dos produtos atuais/futuros no Google, exclusão com histórico por dois meses e retorno da animação da logo.

## Contrato

- `Product.seoTitle` e `Product.seoDescription` são textos editoriais opcionais e separados da identidade e descrição visíveis. Quando preenchidos, substituem respectivamente título e resumo nos metadados da página `/produto/[slug]`, Open Graph e Twitter. Valores ausentes ou em branco mantêm o fallback automático anterior. O template de título do layout permanece aplicável.
- Os campos SEO não alteram nome, descrição pública, slug/canonical, JSON-LD, preço, estoque, compra, frete ou imagens. Não há interface nova nem preenchimento automático nesta implementação. Qualquer preenchimento exige operação editorial autorizada, com texto aprovado para a apresentação exata; os campos não são aceitos como edição pelo PATCH comum.
- Ao salvar pelo PATCH normal, uma mudança de identidade (nome/marca/EAN segundo a comparação existente), do nome persistido (mesmo que apenas em maiúsculas/minúsculas) ou da descrição persistida limpa **ambos** os overrides na mesma transação. Edições comerciais com identidade e descrição preservadas mantêm os textos. Outros escritores que alterem identidade/descrição diretamente também devem limpar os overrides; não se deve reutilizar aprovação editorial de outra apresentação.
- Migration aditiva `20261209120000_product_editorial_metadata`: duas colunas `TEXT` anuláveis, sem alteração dos dados existentes. Aplicar a migration antes do código que seleciona esses campos e regenerar o cliente Prisma. Para reverter o código, as colunas podem permanecer sem uso; não é necessário apagar textos.

- Todo produto publicado já recebe URL pública, título, descrição, canonical, dados estruturados e inclusão dinâmica no sitemap. Reforçar a apresentação desse funcionamento no admin e fornecer feed público atualizado para leitura programada pelo Merchant Center, sem enviar anúncios ou prometer aprovação/indexação.
- A Busca orgânica e o Merchant Center são diferentes: medicamentos podem ter página rastreável, enquanto o feed comercial conserva as regras de elegibilidade. Conexão inicial da conta Google e análise das políticas continuam externas ao site.
- O JSON-LD mantém preço para itens compráveis sob encomenda, mas omite disponibilidade enquanto o limite de encomenda for o único sinal. O estoque de loja mantém `InStock`/`OutOfStock`. O feed do Merchant Center continua filtrando a origem própria.
- Exclusão manda o produto para lixeira, arquiva ofertas vinculadas e libera sua posição na vitrine. Produto sai da loja, pesquisa e sitemap imediatamente. Nenhum produto existente é excluído como parte desta implantação.
- Retenção de **dois meses de calendário**, calculada em UTC, preservando o horário e ajustando para o último dia do mês quando necessário. O admin mostra o prazo exato no fuso de São Paulo.
- Restauração antes do prazo retorna como rascunho, preservando foto, preço e estoque, sem republicar promoções. Exclusão/restauração usam controle de concorrência e auditoria.
- Após o prazo, limpeza automática no processo Node de produção, a cada hora, em lotes limitados. Habilitada pelo Docker Compose; não executada em builds nem em QA local por padrão. Pedidos e lançamentos financeiros preservados; avaliações ligadas ao produto seguem a cascata existente, sem perder a possibilidade de estornar seus bônus, que usa o livro financeiro independente.
- Fotos da biblioteca são preservadas: podem estar compartilhadas ou usadas nos registros de compra. SKU/slug ficam reservados até a exclusão definitiva.
- A logo oficial completa permanece legível durante uma animação CSS leve. Movimento reduzido continua respeitado; sem GIF pesado ou momento mostrando apenas cruz.

## Critérios de aceite

Testes de calendário, concorrência, permissões, lixeira, restauração, prazo expirado, purga limitada e preservação de pedidos/financeiro. Conferência de páginas públicas, sitemap/feed e animação com/sem movimento reduzido. QA de admin com dados sintéticos, backup antes da migração aditiva, validações da stack e verificação pública após o deploy.

## Operação e testes

- `npm test`: calendário, versão/concorrência, autorização das APIs, restauração, purga e paginação do feed, incluindo páginas inteiras de itens inelegíveis e falhas no banco.
- `npm run audit:trash`: componentes reais com HTTP simulado, sem banco; cancelamento, falha/repetição e restauração em 320/390/768/1440 px.
- `npm run audit:trash:db`: exige `PRODUCT_TRASH_QA=1`, host `wimifarma-br-trash-qa`, banco vazio `trash_qa`. Usar exclusivamente container descartável em rede isolada. Confere CHECK, ofertas, restauração, purga idempotente, snapshots dos pedidos e preservação financeira. Nunca apontar para a base comercial.
- `node scripts/brand-ui-audit.mjs`: marca completa e animação normal/reduzida, cinco páginas e quatro larguras.
- `PRODUCT_MAINTENANCE_ENABLED=false` desliga o worker após reinício. Não existe botão para antecipar a exclusão definitiva. Após expirar, a restauração é bloqueada; remoção ocorre na próxima execução do worker disponível. Biblioteca de imagens e logs de auditoria ficam preservados.
- Google: cadastrar o sitemap no Search Console e a URL do feed como fonte programada no Merchant Center uma única vez. `GOOGLE_SITE_VERIFICATION` aceita o código de verificação HTML. Não é prova de que a conta foi conectada ou de que produtos foram aprovados.

## Validação local — 2026-09-22

- 153 testes passaram; lint, typecheck, build e validação Prisma aprovados. `npm audit --audit-level=moderate` com zero vulnerabilidades.
- Lixeira: cancelamento sem escrita, recuperação de erro e restauração como rascunho em 320/390/768/1440 px, sem overflow ou erro de JavaScript. Somente fixtures.
- Marca: cinco páginas × quatro larguras, seis campanhas com assinatura oficial, animação ativa no modo normal e estática com movimento reduzido. Nenhuma escrita comercial.
- PostgreSQL descartável: todas as migrations aplicadas; CHECK, restauração, purga idempotente e preservação de pedidos/cashback aprovados. Container e rede de QA removidos.
- Backup `/home/ubuntu/backups/wimifarma-br/daily/20260922T175348Z` validado antes da migration. Primeira implantação `aace806` saudável; worker iniciou e concluiu com zero exclusões.
- Conferência pública: cinco produtos no sitemap (17 URLs), catálogo XML válido e rota da lixeira retornando 401 sem sessão. Contagens comerciais antes/depois iguais: 5 produtos, 1 oferta, 0 pedidos e 0 lançamentos de cashback; nenhum produto na lixeira.
- O feed comercial inicialmente tem zero itens aptos: Kit Kat sem EAN, Dove sem marca, medicamentos regulados e cadastro demonstrativo incompleto. Nada foi preenchido por suposição. Painel mostra contagem da lista carregada e pendências individuais para distinguir descoberta orgânica de elegibilidade Shopping.
- Auditoria da marca repetida no domínio público: cinco páginas × quatro larguras, animação normal/reduzida, seis campanhas, sem overflow, erros de JavaScript ou mutações. Indicadores de elegibilidade e lixeira novamente aprovados no QA responsivo, lint e typecheck.
- Ajuste final `03b0018` reconstruído e publicado; app `healthy`, `/api/health` 200, cinco produtos no sitemap e worker concluindo com `purged: 0`. Conferência na sessão administrativa existente: cinco botões de exclusão, histórico vazio, resumo 5 publicados/0 aptos e diagnóstico do Kit Kat pedindo EAN. Apenas navegação/leitura, sem salvar cadastros.
- Comandos: `npm.cmd test`, `npm.cmd run build`, `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/eslint/bin/eslint.js .`, `node node_modules/prisma/build/index.js validate`, `npm.cmd audit --audit-level=moderate --json`; scripts `product-trash-ui-audit.ts`, `product-trash-db-audit.ts`, `brand-ui-audit.mjs`; `docker compose --profile tools build app migrate`, migration e `docker compose up -d --no-deps --wait --wait-timeout 120 app`.
- Limpeza: servidor local encerrado (porta 3017 livre), container/rede descartáveis removidos. Backup protegido e imagem de rollback `wimifarma-br-app:pre-trash-116c33c` preservados. Contas externas do Google e dados faltantes dos produtos continuam pendentes; publicação técnica não significa aprovação comercial.

## Referências oficiais

- https://developers.google.com/search/docs/appearance/structured-data/product-snippet
- https://developers.google.com/search/docs/specialty/ecommerce/help-google-understand-your-ecommerce-site-structure
- https://support.google.com/merchants/answer/12158480?hl=pt-BR
- https://nextjs.org/docs/app/guides/instrumentation

## Apresentação conferida do Cimegripe — 04/12/2026

O título, a descrição e os dados de compartilhamento da ficha reutilizam a identificação pública já validada para o Cimegripe de 20 cápsulas. A normalização continua exigindo o GTIN 7896523200576 e a apresentação compatível. O endereço canônico usa o slug já publicado. A mudança é no conteúdo retornado pela página e dispensa alterações de cadastro, classificação ou preço.
