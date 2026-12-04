# HTTP e SEO das fichas de consulta — 30/11/2026

## Consulta de retirada em Ivaté — 04/12/2026

As fichas públicas indicam a retirada presencial em Ivaté–PR. O botão abre o WhatsApp da farmácia com nome e EAN do produto e um pedido de confirmação do preço e da disponibilidade. O horário vem da mesma configuração usada no site. A ficha continua sem carrinho, pagamento ou promessa de estoque e os critérios de visibilidade permanecem no leitor público.

## Problema e evidência

Dois GETs comuns, sem cookies, repetidos em produção em 30/11 às 12h08 de Brasília confirmaram que uma identidade privada conhecida e um GTIN sintético ausente retornavam HTTP 200 com `NEXT_HTTP_ERROR_FALLBACK;404` e `robots=noindex`. Não havia artigo de produto, canonical ou conteúdo da ficha. Um produto de consulta público retornou 200 e canonical correto; um slug comercial inexistente retornou 404. Portanto, o HTTP 200 isolado não comprovava publicação ou vazamento de identidade.

As respostas tinham `private, no-cache, no-store`, sem `Age` ou `ETag`; a repetição não indicou cache público. O sitemap continha 3.104 URLs, nenhuma dos controles de consulta, privado ou ausente. O sitemap atual inclui produtos comerciais ativos e categorias, não `CatalogIdentity`. Esta correção não amplia essa política.

## Decisão

`catalogo/loading.tsx` envolve as páginas descendentes em Suspense. O skeleton podia enviar os cabeçalhos 200 antes de a consulta assíncrona executar `notFound()`. O Next informa o 404 no conteúdo e injeta `noindex`, mas não consegue trocar um status já enviado. Isso é o comportamento documentado do framework, não uma autorização para tornar a identidade pública.

A página passa de `(site)/catalogo/item/[ean]/page.tsx` para `(site)/(catalog-item)/catalogo/item/[ean]/page.tsx`. O grupo entre parênteses não altera `/catalogo/item/[ean]` e não introduz outro layout. A ficha deixa de herdar o loading do catálogo. Cabeçalho, rodapé, conteúdo, contato, consulta pública e metadados da página permanecem os mesmos. O catálogo principal mantém seu skeleton. O custo é aguardar a resolução da ficha antes de começar sua resposta, em vez de mostrar o skeleton do catálogo.

Não foram alterados o leitor público, as revisões regulatórias, o banco, robots, sitemap ou cache. Identidades privadas, ausentes e suprimidas continuam indistinguíveis para o visitante. Não se desabilitou streaming globalmente, nem se criou middleware com consulta ao banco.

Referências oficiais: [not-found e status de respostas streamed](https://nextjs.org/docs/15/app/api-reference/file-conventions/not-found), [loading e Suspense](https://nextjs.org/docs/15/app/api-reference/file-conventions/loading), [streaming de metadados](https://nextjs.org/docs/15/app/api-reference/functions/generate-metadata#streaming-metadata) e [route groups](https://nextjs.org/docs/15/app/api-reference/file-conventions/route-groups).

## Regressões e repetição

Na raiz do repositório, usando o executor de temporários do ambiente:

```powershell
node --import tsx --test src/components/site/consultation-catalog-ui.test.ts src/features/catalog-identities/public-policy.test.ts
node 'src/app/(site)/(catalog-item)/catalogo/item/_verification/http-status.mjs'
```

O primeiro comando verifica os cartões, o contato sem alegações comerciais, o canonical público e a rejeição de página e metadados quando o leitor nega a identidade. O segundo inicia e encerra uma fixture Next local, exclusivamente em loopback e com dados sintéticos. Usa a página real, substitui a consulta ao banco e os componentes periféricos e replica os loaders ancestrais; não usa sessão, banco, pedido ou serviço externo. Verifica item público 200/canonical/sem compra, item negado 404/noindex/sem canonical, slug inexistente 404 e catálogo principal 200 com skeleton e layout compartilhado. `--compare-baseline` acrescenta a topologia antiga, que reproduz 200 para o item negado.

A fixture é uma validação manual deliberada, fora da descoberta automática de testes, pois compila um servidor Next. No Windows, corrige somente suas entradas webpack relativas entre os discos do repositório e do temporário; não modifica a configuração da loja. Requer dependências já instaladas e não as baixa. A prova local usa Next 15.5.28 instalado; o manifesto pede 15.5.29. Isso não substitui build e smoke da imagem exata de publicação.

Validação local: seis testes dirigidos passaram; a fixture HTTP passou nas quatro rotas, após a topologia anterior reproduzir a falha; lint específico terminou sem erros ou avisos. O conteúdo de `page.tsx` foi movido sem alterações, com o mesmo blob Git `2b3ccfd56e99059d9faa91bc4af4dd0b38fadcf3`. Não houve build integral ou publicação nesta frente.

Os recibos de produção e a comparação RED ficam em `D:/Codex-outputs/wimifarma-br/auditoria-catalogo-item-http-2026-11-30/`. Nenhuma alteração foi publicada por esta frente. Após a publicação coordenada, repetir GET comum com os controles público, negado e ausente; confirmar status 200/404/404, `noindex` e ausência de canonical nos negados, canonical da ficha pública e ausência dessas identidades no sitemap. Não interpretar apenas o status como prova de visibilidade.
