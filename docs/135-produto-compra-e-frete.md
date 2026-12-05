# 135 — Apresentação da compra e consulta de frete no produto

## Produto sem estoque — 04/12/2026

Na ficha de produto ativo, quando o estoque de vitrine é inferior a uma unidade, o painel informa “Produto indisponível” e mantém somente a ação “Avise-me quando chegar”. Não exibe consulta de retirada na loja nem um botão desabilitado de indisponibilidade. O aviso usa o fluxo existente de inscrição e consentimento.

Atendimento assistido por prescrição e retirada explicitamente sujeita à confirmação continuam prioritários, inclusive enquanto aguardam saldo. Produtos com compra disponível, cartões, checkout e fichas de consulta sem registro de produto preservam seus fluxos. A regressão de interface cobre a ficha sem estoque, essas duas prioridades e os cartões existentes.

## Busca de endereço e cotação por CEP — 24/11/2026

A busca de endereço tenta o ViaCEP primeiro e usa a BrasilAPI CEP v2 quando a primeira base está indisponível ou não encontra o CEP. As duas consultas têm prazos limitados e enviam apenas o CEP digitado. A resposta precisa corresponder ao CEP pedido. CEPs gerais de município podem voltar sem rua e bairro, que o cliente pode preencher. Quando falta confirmação, o sistema orienta conferir o CEP ou informar o endereço manualmente.

Em Salvador, o CEP `40020-000` retornou ausência no ViaCEP e Rua Chile na BrasilAPI. O cálculo de frete depende dos produtos, da embalagem e da resposta de cada transportadora. A rejeição da cotação do Melhor Envio usa mensagem própria do frete, e serviços válidos de outras rotas continuam disponíveis quando aprovados para aquele carrinho.

## Apresentação — 01/11/2026

O detalhe público do produto deixa de mostrar o bloco expansível “Sobre o PMC e a comparação de preços”, o aviso “Em estoque, sujeito à confirmação da farmácia” e a mensagem de pagamento combinado no atendimento junto dos botões de compra. O preço atual, a referência PMC e seu percentual continuam usando os mesmos cálculos. A alteração não modifica preços cadastrados, estoque, limites de quantidade, elegibilidade de compra, receitas ou gateway.

A galeria do detalhe também deixa de exibir a legenda visual “Imagem ilustrativa” na arte institucional de medicamento. A identificação acessível permanece no `aria-label` do placeholder, indicando que a ilustração não representa a embalagem do produto. Cards e demais usos do placeholder mantêm sua apresentação anterior.

O teste de apresentação da página verifica a ausência do bloco e da mensagem removidos, mantendo galeria, compra, entrega, relacionados e informações do produto.

Na revisão de 12/11/2026, a ficha passou a separar concentração e contagem para medicamentos como a dipirona Medley de 1 g com 10 comprimidos. Kits com composição explícita exibem os componentes e a unidade comercial do conjunto. As medidas de conteúdo vêm da apresentação cadastrada. Peso e dimensões de envio vêm do perfil logístico.

A revisão de 01/12/2026 distingue a marca Kit Kat da indicação de kit. A ficha só apresenta o produto como kit quando o nome traz uma indicação de conjunto separada da marca. A quantidade continua contando a embalagem comercial cadastrada.


Na revisão de 03/12/2026, a ficha de alimentos passou a orientar a consultar no rótulo os ingredientes, alergênicos, validade e conservação. O texto genérico deixou de presumir que o produto deve ser aplicado em determinada área. A regra usa o tipo cadastrado, com a categoria legada como apoio apenas em cadastros sem tipo específico, e preserva a orientação de bula para medicamentos. Os dados de composição e identificação continuam vinculados à apresentação cadastrada.

## Orçamento público separado da aprovação de transporte

No checkout, a opção de transportadora identifica pelo nome os itens do carrinho que exigem atendimento farmacêutico e mantém a orientação de falar com a equipe. A cotação automática atende até 20 unidades no pedido. Acima desse limite, a mensagem orienta combinar a embalagem e calcular o frete com a farmácia.

Produto e diálogo do catálogo passam a consultar `POST /api/fretes/estimativa`, com corpo estrito contendo apenas `productId`, `postalCode` e `quantity` (até 20 unidades). Produto ativo, preço atual, peso, medidas e características de carga são recuperados no servidor. A consulta mantém validação de origem/JSON/tamanho, limite de requisições e resposta privada sem cache.

Perfis completos ainda não revisados podem receber orçamento real do Melhor Envio. Nesse caso, a interface identifica a estimativa e informa que o envio ainda está em preparação. O resultado contém somente transportadora, modalidade, preço e prazo, sem token de checkout, perfil, empacotamento ou custos privados. Não há habilitação automática de transporte nem alteração de produto, preço, estoque ou pedido. O refresh OAuth operacional existente continua funcionando, inclusive a gravação cifrada da integração quando necessária.

Perfis prontos continuam respeitando os serviços aprovados e só recebem benefício de frete quando as regras existentes de elegibilidade, custo e margem permitirem. Uma lista vazia em rascunho ainda não revisado representa ausência de aprovação e permite somente o cálculo teórico; em perfil revisado, a lista vazia continua bloqueando a consulta. Listas não vazias mantêm sua restrição em ambos os casos. Estimativas de rascunhos não recebem promessa de gratuidade. Carga ausente permanece desconhecida; serviços explicitamente bloqueados são excluídos, medicamentos mantêm a seleção restrita e produtos assistidos conservam seu fluxo. O checkout permanece na rota assinada anterior e revalida o carrinho final.

A leitura produtiva de 01/11 encontrou 3.068 produtos ativos: 3.056 com os quatro campos físicos preenchidos, todos estimados, e 12 incompletos; dois perfis estavam habilitados/revisados. O Ablok do exemplo já possuía dados estimados completos, mas estava desativado e sem revisão. O bloqueio anterior acontecia antes da consulta ao provedor e não demonstrava falta de cobertura do CEP.

Os 12 incompletos não foram preenchidos indiscriminadamente: há conflitos documentais de unidade/apresentação, classificação ainda pendente, um SKU sem referência física auditada e seis publicações recentes somente Avise-me com físicos desconhecidos. Cordarex possui EAN; a menção anterior de ausência desse código foi corrigida após a consulta detalhada. As guardas documentadas em [129](129-hipoteses-por-tipo-de-embalagem.md) e [134](134-prontidao-logistica-publicacao.md) continuam preservadas. Uma simulação não comprova pesagem, encaixe físico ou aceitação de carga. A continuidade explícita das hipóteses e a prova de 11 preenchimentos estão em [136](136-revisao-comercial-e-estimativas-finais.md).

## Verificação

A revisão independente aprovou a apresentação e o novo contrato público, sem enfraquecer `validateShippingProduct`, `validateOrderShipping` ou a política de publicação. Os dois testes da nova rota/serviço passam a integrar `test:security`, além da seleção de frete. O último ajuste visual apenas omite notas regulares sem subsídio ou progresso, mantendo os benefícios relevantes.

- Apresentação: 13 testes dirigidos; backend e regras de transporte: 15 testes, com dois casos ampliados posteriormente; interface principal: 19 testes, incluindo 320/390/1440 px; catálogo/cartão: cinco testes. Essas seleções podem se sobrepor e não representam uma contagem única somada.
- Uma fixture adicional não conseguiu iniciar Chromium sob carga (`Timeout 180000ms`), antes de executar suas asserções. A repetição somente desse arquivo, depois de encerrar as outras rodadas, passou nos cinco casos. Não se aumentou o timeout nem se omitiu a falha inicial.
- Segurança: 503/503, zero falhas. ESLint completo, typecheck e Prisma validate passaram. A primeira sequência de checks foi interrompida durante typecheck; a retomada executou somente os checks pendentes, após confirmar que os processos anteriores haviam encerrado.
- Auditoria de produção: três alertas baixos, quatro moderados, nenhum alto/crítico. Auditoria completa: três baixos, 17 moderados, nenhum alto/crítico. Logs completos preservados fora do Git; dependências não foram atualizadas nesta tarefa.

Uma rodada isolada adicional no código conjunto `5f06c2aaf5e4bf3cd970e479ab7cd97b5f59112f`, incluindo a alteração concorrente da apresentação do login, passou em lint dirigido, typecheck, Prisma validate e 503/503 testes de segurança. As revisões independentes aprovaram também a exceção da lista de serviços vazia somente para rascunhos não revisados e a preservação dos contratos de autenticação.

## Verificação pública — 01/11/2026, 21h58 (Brasília)

As alterações estão disponíveis no site público. A rodada inicial construiu a imagem Linux, mas o operador interrompeu antes da troca do app ao validar a ausência de labels no Compose. O operador corrigido detectou uma troca concorrente do app e encerrou por `PREFLIGHT_APP_CHANGED`, sem substituir o serviço de outra manutenção. Não se repetiram fases consumidas nem se alterou a autorização canônica de publicação. O app atualmente saudável já contém o comportamento solicitado, comprovado pelas consultas públicas abaixo.

Para uma unidade de Ablok 100 mg 30 comprimidos, a rota pública retornou `mode: "estimate"`, sem token ou benefício de gratuidade:

| CEP | PAC | SEDEX | Prazo PAC / SEDEX |
| --- | --- | --- | --- |
| 87501-070 — Umuarama | R$ 18,35 | R$ 20,84 | 9 / 5 dias |
| 01001-000 — São Paulo | R$ 18,35 | R$ 20,84 | 10 / 6 dias |
| 69005-070 — Manaus | R$ 58,96 | R$ 70,31 | 26 / 10 dias |

Os prazos incluem o preparo configurado. São cotações daquele momento, calculadas pelo Melhor Envio com o perfil estimado cadastrado; não são tarifas fixas, pesagens confirmadas nem garantia de cobertura e aceitação para todo o catálogo. Um rascunho real de Sitagliptina + Metformina, com lista vazia de serviços aprovados, também retornou PAC e SEDEX somente como estimativa.

O HTML público não contém os três textos de compra removidos nem a legenda visual da galeria, preservando título e preço. A API rejeitou peso enviado pelo cliente com HTTP 422, origem externa com HTTP 403 e o perfil incompleto de Clopidogrel com HTTP 422. As respostas mantiveram a política sem cache. Nenhum pedido, pagamento ou etiqueta foi criado, nem produto ou perfil logístico foi alterado pelos testes.

O app permaneceu saudável e com a mesma identidade durante as verificações; o PostgreSQL preservou sua identidade e início de execução anteriores. O Git observado no servidor estava em `5f06c2aaf5e4bf3cd970e479ab7cd97b5f59112f`. A imagem ativa não possui label OCI de revisão: a evidência comprova o comportamento público, mas não estabelece sozinha uma correspondência exata entre o commit e o artefato em execução. O recibo e os logs privados estão em `outputs/product-shipping-2026-11-01/`, fora do Git.
