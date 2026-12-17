# Publicação ANB para retirada exclusiva

## Escopo e autorização

O padrão de publicação continua exigindo a revisão logística existente. Um ADMIN pode optar explicitamente por publicar um Product de distribuidor em DRAFT para **retirada na farmácia somente**, sem declarar peso ou medidas reais. Nenhum produto é ativado automaticamente e não há migration ou alteração de registros anteriores.

O servidor exige identidade preservada (nome, fabricante e GTIN), transição DRAFT para ACTIVE, origem DISTRIBUTOR antes e depois, ausência de bloqueio Avise-me e de atendimento assistido. Controlados, receita não classificada quando exigida, antimicrobianos e Farmácia Popular não passam por essa opção. Receita comum continua sujeita às regras atuais de classificação e conferência. Foto e revisão ADMIN, classificação, CMED, tributação, acréscimo, preços e demais controles existentes permanecem obrigatórios conforme aplicáveis.

É necessária uma oferta ANB vigente, disponível e elegível para compra, com GTIN correspondente, saldo numérico positivo e cota livre. Não se usa oferta vencida, estoque desconhecido, outra distribuidora ou fallback de encomenda para aprovar essa publicação. O cadastro continua sendo uma oferta da loja, sem criar pedido ou reserva no fornecedor.

## Contrato para o aplicador

No painel **Catálogos → Distribuidoras → Editar**, o ADMIN vê a opção “Publicar somente para retirada na farmácia (ANB)” apenas em rascunhos elegíveis pela avaliação comercial do servidor. A opção começa desmarcada e fica disponível após selecionar o status Publicado. É necessário marcá-la explicitamente antes de salvar; abrir o formulário não grava nem ativa nada. Outros perfis não veem essa opção. A elegibilidade da listagem é apenas uma indicação: o PATCH revalida o destino e a oferta na transação.

Usar o PATCH autenticado existente `/api/produtos/{id}`, com o corpo normal completo do editor e:

```json
{
  "status": "ACTIVE",
  "expectedUpdatedAt": "2026-12-16T12:00:00.000Z",
  "publishPickupOnly": true,
  "photoReviewConfirmed": true
}
```

O exemplo mostra apenas os campos de controle. O chamador deve enviar os demais campos exigidos pelo schema normal e preservar seus valores atuais, inclusive identidade, descrição, preço, estoque, receita, cashback e WimiCoins. A revisão de foto deve ser real e vinculada à biblioteca; a flag não substitui a seleção de uma foto válida. Não enviar `pickupOnly` dentro de `shippingProfile`: a API recusa essa injeção. O corpo não permite publicar em retirada exclusiva por omissão, `false`, string ou valor numérico.

A aprovação ocorre na transação já existente, sob locks de catálogo/produto e comparação de `updatedAt`. O servidor grava `shippingProfile.pickupOnly=true`, `enabled=false` e `transportReviewed=false`. Rascunhos estimados válidos preservam medidas e proveniência apenas como planejamento; nos demais casos, o perfil começa com base `unknown` e campos físicos nulos. Esse perfil não comprova medição ou aprovação de transporte. A auditoria `PRODUCT_UPDATED` inclui `pickupOnlyPublication`, fornecedor ANB e `offerId` validado. Não há criação de um segundo Product.

## Compra e entrega

- O DTO público leva apenas `pickupOnly`; o perfil e os dados comerciais privados continuam omitidos.
- Ficha, cartões, estimador e carrinho informam retirada exclusiva. O checkout força PICKUP e descarta a seleção de frete em memória, inclusive em carrinho misto.
- O backend relê os produtos sob lock e rejeita qualquer DELIVERY com esse marcador, para CEP local ou nacional, com ou sem token de cotação. Campos enviados manualmente pelo cliente não liberam entrega.
- A estimativa pública rejeita o produto antes do retorno local. Cotação de carrinho, serviços permitidos e validação de cotação assinada rejeitam o marcador bruto, inclusive malformado.
- O resolvedor comercial mantém a exigência de ANB vigente, saldo literal positivo e cota livre durante a compra e a preparação de pagamento. O item do pedido grava `supplierDemandAllowed=false`. A reserva própria é somada de volta apenas para a conferência do próprio pedido; reservas liberadas, insuficientes ou incompatíveis bloqueiam pagamento. A expiração da oferta impede uma nova compra ou início de pagamento; não altera retroativamente a conciliação de cobrança já criada.

## Edições e futura liberação de transporte

Omissão do perfil conserva o marcador no banco. Substituição por rascunho, invalidação de identidade e edição comum também não removem a restrição. Dados estimados podem permanecer como planejamento em rascunho, sem habilitar transporte. Revisão de transporte estimado não libera esse perfil.

Para retirar a restrição, usar o fluxo ADMIN de fretes `PUT /api/admin/fretes/produtos/{id}` com `releasePickupOnly:true`, `updatedAt` atual e `profile` completo. A base `measurementBasis:"measured"` deve estar explicitamente no JSON, com peso e três medidas reais, transporte habilitado/revisado, carga informada e serviços aprovados compatíveis. Defaults do parser, estimativas e edição genérica não substituem essa liberação. A mudança mantém CAS e auditoria `PRODUCT_SHIPPING_UPDATED` com perfis anterior/posterior e `releasePickupOnly:true`. Não combinar com liberação Avise-me.

## Validação

As regressões cobrem autorização, opt-in, identidade, fotos, assistência, oferta vencida/sem saldo/sem cota, persistência do marcador, publicação sem peso, carrinho misto, DELIVERY manual, cotação antiga, estimativa local/nacional, reserva/pagamento e liberação futura somente com medidas reais. Testes usam dados sintéticos e adaptadores locais; não comprovam produção, transporte ou aceite do fornecedor.

## Estimativa para o contrato direto dos Correios em 17/12/2026

Para a operação ANB, o titular solicitou entrega com dimensões e peso estimados. O fluxo individual do painel continua exigindo medição real para remover a exclusividade de retirada. A revisão em lote usa a função de servidor `reviewAnbEstimatedShipping` como alternativa explícita. Nenhuma rota pública ou permissão de colaborador foi adicionada.

O operador precisa comprovar uma sessão ADMIN vigente e a conta administradora ativa. Deve conferir apresentação, bula, conservação em temperatura ambiente, proteção e transporte para cada GTIN. A revisão abrange apenas produtos ativos ANB de receita comum, inicialmente restritos à retirada, com pacote estimado completo e sem restrição conflitante. A aprovação mantém a caixa original lacrada, com proteção contra impacto, umidade, luz e calor. Para colírios exige também vedação e identificação nas três faces. Inaladores só entram se o conjunto contém pó seco sem propelente e a apresentação foi conferida. Conservação especial, antimicrobianos e controle especial ficam fora.

A prévia e a aplicação autenticadas devem usar a mesma lista e o mesmo plano. Sob trava de catálogo, produto e oferta, confira ID, EAN, nome, revisão, perfil completo, cota livre, preço, ST, validade e disponibilidade. Registre na auditoria de produto o perfil anterior, perfil novo, oferta e evidência individual, com o hash do plano. Qualquer divergência aborta o lote. Reverter por revisão administrativa com comparação da versão e dos perfis, preservando o histórico de auditoria.

A base continua `estimated`. Somente o canal [Correios direto](correios-direto-checkout-2026-11-18.md) recebe aprovação PAC 03298 e SEDEX 03220. Os intermediadores ficam sem serviços aprovados. O marcador interno `anbCurrentOfferRequired` mantém a exigência de oferta ANB vigente com saldo literal e cota livre após abrir o transporte. Edições comuns conservam essa exigência. Falta de oferta ou vencimento impede nova compra para qualquer modalidade. A conferência farmacêutica permanece obrigatória.

Validar o carrinho e as cotações por CEP depois da aplicação. Na expedição, medir e pesar o pacote protegido, conferir os limites de conservação durante o trajeto e refazer a cotação se necessário. A habilitação depende da cobertura no CEP e do serviço disponível. Ela não comprova a aceitação física da postagem.
