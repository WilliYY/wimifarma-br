# Ofertas: seleção semanal disponível

## Natal de 2026

De 9 a 25 de dezembro, pelo horário de Brasília, a faixa do cabeçalho anuncia as Ofertas de Natal em toda a loja. A home e `/ofertas` exibem o banner com a marca oficial. O botão da home leva a `/ofertas`. Nessa página, o botão vai à seleção.

O selo individual destaca descontos reais de produtos disponíveis com estoque próprio nas categorias promocionais de higiene, beleza e bomboniere. Itens de distribuidoras atualmente chegam à vitrine com preço comercial sem preço promocional separado. Produtos no preço atual, indisponíveis, fichas de consulta, medicamentos e categorias com alimentação infantil sem classificação promocional ficam fora do selo individual. Preço, estoque e seleção semanal seguem as regras abaixo.

Banner, faixa e selo saem automaticamente em 26/12/2026 às 00h de Brasília. Uma aba que já está aberta atualiza na virada ou ao voltar de suspensão. O cabeçalho semanal anterior reaparece na mesma rota. A vigência fica em `src/features/offers/christmas.ts`, com artes em `public/campaigns/natal-2026/`.

A rota `/ofertas` reúne até 200 produtos elegíveis. Promoções reais têm prioridade. Quando houver menos de 200 promoções, a seleção completa a meta com produtos disponíveis no preço atual. Esses cartões recebem o texto **Preço atual**. O desconto e a comparação de preço continuam sendo calculados pelas regras existentes do cartão.

A página destaca a seleção da semana e organiza os cartões em até quatro colunas no desktop. Itens sem desconto exibem **Preço atual** no cartão. A navegação por categorias, os filtros, a ordenação e a compra continuam na própria página.

A semana começa na segunda-feira às 00h em `America/Sao_Paulo`. A ordem e a escolha são determinísticas durante a semana, independentemente da ordem do banco. A rotação ocorre entre produtos elegíveis e mantém promoções antes dos complementos. Mudanças reais de estoque, validade e preço podem retirar itens durante a semana. Se houver menos de 200 elegíveis, a página mostra a quantidade real e nunca completa com indisponíveis.

Estoque próprio usa a resolução comercial existente, incluindo bloqueio logístico. Produtos de distribuidora exigem foto pública, perfil de envio revisado e compatível, preço elegível para o checkout e pelo menos 10 unidades livres na oferta que determina o preço. O preço continua vindo da resolução comercial, com as mesmas regras fiscais e de teto.

Uma oferta dessa distribuidora pode entrar por vigência e alocação atuais ou por observação de saldo literal das últimas 72 horas, vinculada ao mesmo GTIN e fornecedor. O saldo mais recente e o saldo da oferta precisam sustentar o mínimo. Zero mais recente retira o item. O preço de tela serve para reter um item quando o valor alcança o preço de venda líquido do Pix. A observação não grava custo faturável, preço, validade ou estoque próprio.

Entre os produtos de preço atual, priorize os de distribuidora e as capturas das últimas 24 horas. Um zero nas últimas 24 horas reduz a prioridade, mesmo após reposição. Nessa faixa, pelo menos 50 unidades ou positivos em datas distintas sem ruptura também elevam a prioridade. A alternância de categorias e o sorteio semanal ocorrem entre itens da mesma prioridade. Os dados internos da cotação ficam fora dos cartões. Receita, controlados, Farmácia Popular e medicamentos sem classificação promocional consistente ficam fora.

A seleção global precede filtros, busca, ordenação e paginação. Os filtros não geram outros 200 produtos. A lista usa os componentes existentes, 24 cartões por página, consulta leve de candidatos, verificação da foto principal e hidratação da galeria e benefícios somente para os IDs visíveis. A consulta inicial descarta estoque próprio zerado e produtos de fornecedor sem oferta compatível com saldo confirmado recente ou com alocação vigente. O domínio comercial ainda confere o GTIN, a data da observação, o preço e a logística de cada resultado. Identidades de consulta não entram. A seleção, a contagem e o carregamento dos cartões da vitrine usam o mesmo snapshot `RepeatableRead`. Se o estoque mudar durante uma requisição, os cartões e a contagem permanecem coerentes naquela resposta. A próxima consulta e o checkout verificam o estado comercial vigente.

Validação: `src/features/offers/weekly-selection.test.ts` cobre virada de semana de Brasília e ano, estabilidade, rotação, limite, deduplicação, preço preservado, catálogo curto, receita/controlados, preço inválido e oferta vencida ou sem cota. `storefront.test.ts` cobre paginação e preço oficial, ausência de identidades de consulta e preservação da política geral de encomenda.

### Referência PMC e prioridade — 03/12/2026

A prioridade de promoção considera somente a redução real do preço cadastrado para o preço promocional. PMC isolado não torna o produto uma promoção: o candidato conserva a prioridade de preço atual, abaixo das promoções reais, respeitando todos os demais critérios de disponibilidade. O PMC elegível é identificado como “PMC de referência”, sem percentual OFF ou riscado.

### Genéricos, perfumaria e selo da página inicial — 04/12/2026

Dentro das promoções e dos itens no preço atual, a seleção alterna genéricos classificados como isentos de prescrição e perfumaria. Os demais itens elegíveis completam o espaço de cada grupo. A rotação segue o calendário de Brasília e as regras de saldo, evidência recente e preço continuam em vigor.

O atalho mostra o selo gráfico “Até 90%” dentro do círculo e exclusivamente **Ofertas** abaixo, no celular e no desktop. O selo representa o teto definido pela loja, explicado na página de destino. A legenda e o nome acessível não incluem o desconto dinâmico do destaque; o clique continua levando a `/ofertas`.

Na ordem inicial da vitrine, o primeiro cartão é o produto disponível que sustenta o percentual do destaque. Em caso de empate prevalece a ordem semanal. O destaque, o cartão e a ficha calculam o desconto sobre os mesmos valores em centavos e exibem o percentual inteiro já atingido. Uma redução de R$ 100,00 para R$ 10,01 exibe 89%. Para R$ 10,00, exibe 90%. Uma redução superior a 90% fica fora dessa seleção específica. O preço do catálogo segue o cadastro comercial.
