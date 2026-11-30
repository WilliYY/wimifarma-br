# Aviso de reconferência de aquisição no pedido sob demanda

O detalhe administrativo mostra um aviso antes das ações de confirmação quando
o pedido está `PENDING`, existe item `DISTRIBUTOR` com
`supplierDemandAllowed === true` e o usuário é ADMIN. A interface reutiliza a
permissão administrativa já transmitida em `canManageCredits`; a página fornece
esse valor somente para o papel ADMIN. Nenhuma permissão de API foi alterada.

O aviso orienta reconfirmar custo, unidade faturada e disponibilidade com o
fornecedor. Explica que os valores dos itens são os preços de venda do pedido e
não comprovam o custo atual de aquisição. É informativo: não desabilita ações
nem altera a compra sob demanda. Não exige aceite nem consulta fornecedor.
Itens, totais, preços, pagamento e status são preservados. Os bloqueios existentes de pagamento e
receita permanecem sob seus contratos próprios.

## Evidência disponível e limites

`src/app/admin/pedidos/page.tsx` inclui os itens e serializa seus campos escalares
existentes. O indicador `OrderItem.supplierDemandAllowed` já está persistido e
chega ao cliente; esta mudança apenas o declara no tipo da UI. A fonte do
fornecedor e o EAN já aparecem em `OrderSupplyView`.

O DTO não inclui `SupplierInventoryReservation.unitCostCents` nem a data de
observação ou validade da oferta. A data do pedido não equivale à data de
cotação. Por isso o aviso não mostra custo reservado, data, validade, margem,
pico ou alegação de prejuízo. Não consulta histórico e não usa ou reage a
`DISPLAY_PRICE_ONLY`. Não cria integração, evento ou aviso novo no Miauby.

Itens de estoque físico, flag ausente/falsa e pedidos que já saíram de PENDING
não exibem este aviso. A flag ausente não é inferida a partir do fornecedor ou do
nome do produto. Retirar o bloco e a tipagem opcional reverte a UI, sem operação
em banco.

## Validação local

`src/components/admin/orders-panel-demand-notice.test.ts` exercita o painel real
em navegador headless isolado, com pedidos sintéticos e todas as requisições
interceptadas. Cobre ADMIN, usuário sem a permissão, flag ausente/falsa e estoque
físico; valida aviso antes das ações, ausência de novos requests, confirmação
habilitada e o mesmo PATCH de status, preservando itens, total e pagamento. Não
usa dados reais, site da loja ou fornecedores e não comprova deploy.
