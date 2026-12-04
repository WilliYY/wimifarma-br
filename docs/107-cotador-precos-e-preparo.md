# Cotador, histórico de custo e preparo

O pedido continua disponível a qualquer hora. Itens de distribuidora com oferta comercial elegível podem seguir pelo checkout. Saldo desconhecido e conferência vencida mantêm as condições já calculadas quando a oferta ainda passa nas regras comerciais. Uma falta do Cotador entra no histórico. Quando a operação usa sincronização explícita de disponibilidade e a leitura atual comprova falta no EAN exato, o saldo da oferta daquele fornecedor passa a zero. Produto sem preço válido, com oferta retirada manualmente ou bloqueado pelas regras de receita, teto, fiscal ou logística mantém as restrições existentes. Estoque físico da loja segue a disponibilidade cadastrada.

No painel administrativo, abra a oferta existente do fornecedor e use **Registrar indisponibilidade** depois de conferir o EAN exato no portal. A confirmação vale por cinco minutos e registra o motivo com o ADMIN na auditoria. O saldo daquela oferta passa a zero sem nova conferência de custo. A compra pode continuar se outra oferta elegível atender ao pedido. Sem oferta válida, a ficha usa **Avise-me** e permite consultar a retirada com a farmácia. Falha de consulta e resultado sem EAN não comprovam falta.

## Preço de distribuidora

- O custo final confirmado continua na oferta do fornecedor. O custo-base fica vinculado ao EAN e entra no cálculo do preço com o acréscimo configurado. O teto de venda vigente continua obrigatório nos casos aplicáveis.
- Na criação de novos produtos pelo `import-supplier-pilot.ts`, a base da oferta elegível escolhida é gravada junto do preço em `supplierPricingBasis`, vinculada ao EAN normalizado. Uma troca posterior para oferta menor ou o vencimento da conferência não reduz essa base. O acréscimo manual continua recalculando o preço sobre a base, respeitando o teto; `Product.price` não é usado como piso. Produtos existentes seguem pelo monitor de cotações, sem preenchimento retroativo global.
- A primeira revisão parte do custo usado na venda. Uma redução de R$ 50 para R$ 48 entra no histórico e mantém a base de R$ 50. A faixa de 15% identifica oscilações. Quedas acima da faixa e quedas persistentes também preservam a base. Promoção do fornecedor fica no histórico para eventual decisão comercial manual.
- Aumento comum confirmado pode elevar a base quando altera o custo usado na venda. Aumento de pelo menos 30% junto com R$ 0,50 por unidade, ou de R$ 15 por unidade independentemente do percentual, exige revisão do administrador. De R$ 1 para R$ 3 por unidade exige confirmação.
- Para aplicar uma alta acima desse limite, o ADMIN confere EAN e unidade e informa o motivo em até 300 caracteres. O histórico guarda o motivo informado na observação aplicada. O campo é opcional nos registros anteriores. Promoções e observações só de tela continuam fora da atualização comercial.
- Em Produtos / Catálogo, o cartão mostra o custo da oferta selecionada. Quando a regra conserva outra base para a venda, o cartão e a edição mostram também essa base. O acréscimo continua sendo aplicado à base exibida na prévia.
- Uma reserva de pagamento em andamento adia atualização da oferta. A observação continua disponível para análise e uma nova cotação permite reaplicar a regra após a liberação. Pedidos já feitos conservam os valores contratados.
- Em **Admin → Produtos / Catálogo → Comparar ofertas**, o histórico de cada EAN reúne custo, fornecedor, situação e data de captura. A mediana é a dos menores custos regulares dos dias com cotação nos últimos 30 dias, depois de cinco dias com dados. O histórico pode ser consultado por ADMIN na mesma API privada da comparação.
- O gráfico também distingue a **menor promoção registrada** (`PROMOTION_RECORDED`) e a **maior alta em revisão** (`SPIKE_REVIEW`) por dia de Brasília. As duas séries coexistem com o custo regular, a base e o preço exibido pela ANB, inclusive quando ocorrem no mesmo dia. Promoções, altas em revisão e preços somente de tela não entram na mediana regular. A tabela mantém todas as observações, com fornecedor, hora, valor e bases anterior e após a conferência quando disponíveis. Altas em revisão exibem **Razão não registrada**: o status não é uma justificativa para confirmar o aumento. Essa visualização não confirma custos nem publica preços.
- Quando a revisão grava `increaseReason`, o gráfico distingue a **maior alta aplicada com motivo informado** por dia, inclusive quando a oferta sobe e a base é mantida. A tabela exibe o motivo informado pelo ADMIN. Quando a base aumenta sem motivo registrado, a tabela sinaliza a lacuna. A mediana conserva a regra existente para custos regulares e exclui altas ainda em revisão.

### Acréscimo mínimo para itens de baixo custo

Para um produto ativo de distribuidora com classificação não medicamentosa confirmada e base de custo de até R$ 5,00, o ADMIN pode conferir um acréscimo bruto mínimo de R$ 1,00 em **Editar venda e classificação**. O preço usa o maior valor entre a base com o percentual configurado e o piso aprovado. O percentual cadastrado continua sendo a referência. Se já produzir um acréscimo de pelo menos R$ 1,00, a conferência não grava um ajuste.

Antes de aprovar, o sistema reconfere a mesma oferta selecionada para venda, com custo unitário e horário da observação iguais aos exibidos, vigência, saldo numérico e cota disponível. O ADMIN informa o EAN lido na página do concorrente, seu preço unitário e a fonte HTTPS. A comparação precisa ter sido feita nas últimas 24 horas. O serviço recusa EAN divergente, piso acima do preço concorrente ou do teto cadastrado, produto inadequado e pedidos ou reservas em aberto. O site não consulta a URL informada.

A aprovação grava o valor do piso e audita a base, o preço anterior, o custo vigente e a comparação. A vitrine, o checkout, as reservas e a conferência de pagamento usam a mesma resolução comercial. O piso já aprovado continua registrado depois que a evidência vence. Aumentar esse piso exige uma nova conferência de custo e concorrência. O monitor preserva o piso ao atualizar a base do mesmo EAN. Mudanças de classificação e tetos continuam limitando a aplicação. A regra não altera estoque, vigência, preço promocional ou percentual por conta própria.

## Preparo de encomendas

O corte é às **17h, horário de Brasília**, inclusive. Antes desse horário, o pagamento confirmado entra na fila do dia. Às 17h ou depois, entra na próxima janela. O recebimento de fornecedores ocorre de terça a sábado. A previsão de itens da distribuidora combina a próxima data de recebimento com o fechamento às 18h30. A tela de entrega indica a data se o pagamento fosse confirmado naquele momento. O sistema recalcula na primeira confirmação reconhecida e preserva a data nas reentregas do webhook. A previsão de preparo antecede o trânsito da transportadora e pode passar do dia seguinte. O cálculo segue o calendário semanal e ainda não usa calendário de feriados.

Na estimativa nacional, o preparo e o trânsito da transportadora são somados em dias úteis de segunda a sexta, sem calendário de feriados. O preparo considera os dias posteriores à data local atual até a data de prontidão, inclusive, e respeita o mínimo configurado em `ShippingSettings.preparationDays`. Como a prontidão da distribuidora é futura, aplica-se também um piso conservador de um dia útil: sexta antes do corte, com prontidão no sábado, não resulta em promessa de zero dias, mesmo se configuração e trânsito forem zero. Por exemplo, sexta-feira 16/10/2026 às 17h prevê prontidão na terça-feira 20/10 às 18h30: são quatro dias civis, mas dois dias úteis de preparo. Com três dias úteis de trânsito, a estimativa nacional é de cinco dias úteis, salvo mínimo configurado maior. O estoque físico usa somente o preparo configurado. A data `readyAt` e o intervalo civil `preparationDays` persistido no pedido permanecem preservados; `preparationBusinessDays` serve à composição e reconferência do prazo nacional.

## Importação da conferência

Usar a parte original `schemaVersion: 2` do Cotador, em lote de até 50 produtos. `--accounts` identifica as contas de fornecedor aprovadas para o piloto em arquivo privado. As impressões digitais e a identidade de cada item devem coincidir com o relatório e o cadastro. A captura só vale por cinco minutos. Uma oferta prévia do mesmo fornecedor é necessária para preservar o código, a condição comercial, a alocação e o teto de venda conferido. O resumo acumulado do Cotador não substitui a parte original. Validar com amostra pequena e ler as decisões antes de autorizar gravação.

```powershell
node --import tsx scripts/import-cotador-observations.ts --report parte-original.json --accounts contas-aprovadas.json
```

O comando acima é somente leitura. Com `--apply`, grava observações e atualizações elegíveis. Pode-se incluir `--sha256` com o hash obtido na origem para verificar a integridade do arquivo. Erros de sessão, ambiguidade, resposta sem identificação, condição incompatível e falta de evidência para o preço ficam para revisão. Importar conferência é uma operação de catálogo. Compra de fornecedor, pedido de cliente e cobrança seguem seus fluxos existentes.

A publicação requer a migração aditiva `20261126120000_supplier_quote_observations` antes de iniciar a nova imagem. O importador usa o banco interno. O site público e a chamada privada da loja não precisam de sessão nos portais das distribuidoras.

## Histórico do preço exibido pela ANB

A ANB pode devolver o EAN exato e o valor mostrado em `Unit c/ST` sem confirmar a apresentação faturada, o mínimo e a condição da conta. A partir da migração `20261127143000_supplier_display_price`, o gráfico privado pode incluir esse valor como **Preço exibido pela ANB**. O painel sinaliza a conferência pendente. A mediana usa somente os custos regulares. A observação de tela fica em `displayPriceCents`, com `unitCostCents` nulo. A operação padrão grava histórico e é idempotente para a mesma evidência.

Use a parte original e o arquivo de resposta sanitizada produzidos na mesma rodada. O importador verifica conta aprovada separadamente, data de Brasília, GTIN exato, coincidência da descrição e do valor entre a grade e a resposta oficial. O histórico do dia aceita a leitura com a hora original, enquanto uma oferta comercial continua exigindo dados de compra atuais. Novos produtos e publicação de perfis de transporte seguem os fluxos descritos em [Prontidão logística](134-prontidao-logistica-publicacao.md).

```powershell
node --import tsx scripts/import-anb-display-observations.ts --report parte-original.json --network resposta-sanitizada.json --accounts contas-aprovadas.json
```

Por padrão, o comando é somente leitura. Use `--apply` após conferir a prévia. Restrinja os artefatos e fingerprints da conta a armazenamento privado. Para conferir o processo de compra da distribuidora, use o [manual do ANB Online](https://www.anbfarma.com.br/anb-online).


## Disponibilidade confirmada e Avise-me

A opção `--sync-availability` lê preço de tela e saldo literal da mesma resposta ANB. O saldo da resposta precisa corresponder ao EAN exato e concordar com os campos conhecidos da grade. Informe a opção na prévia e na aplicação. A observação preserva a hora original. O preço de tela continua separado do custo faturável.

No importador geral, a mesma opção registra saldo zero quando o relatório original confirma indisponibilidade para a oferta e o EAN aprovados. Timeout, sessão expirada, ausência de resultado e resposta parcial ou ambígua mantêm o último saldo. Uma atualização comercial posterior segue a rotina de cotação e sua própria validação.

Saldo zero confirmado exclui a oferta daquele fornecedor da compra regular, dos pagamentos online e da seleção semanal. Outra oferta elegível mantém a compra regular disponível. Se a única oferta estruturalmente válida ficou com saldo zero, o site permite solicitar retirada gratuita com confirmação manual. O pagamento é presencial, sem resgates, cotação de frete, reserva no fornecedor ou prazo de preparo automático. A equipe confere a disponibilidade e o valor no painel antes de confirmar e registrar o pagamento. A solicitação ainda pendente de confirmação pode expirar após 24 horas. Produtos com estoque próprio continuam seguindo o saldo da farmácia. Quando a compra fica indisponível, a ficha reutiliza o **Avise-me** com WhatsApp ou e-mail conforme os canais escolhidos pelo cliente. Uma leitura mais antiga não substitui um saldo mais recente. O saldo monitorado não altera custo, condição, validade comercial, reservas ou estado do pedido. Um saldo positivo não reativa oferta retirada pelo administrador nem libera restrições de receita e transporte.
