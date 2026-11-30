# Troca de CEP no checkout — 30/11/2026

Na edição do CEP, o checkout já limpava rua, bairro, cidade e UF quando os dígitos mudavam, mas conservava número e complemento. A auditoria local reproduziu uma nova rua com número e apartamento do endereço anterior e a etapa marcada como completa. A correção acrescenta número e complemento ao mesmo ramo de limpeza, sem mudar consultas, cotação, créditos, pedido, pagamento ou cobertura local.

Alterar somente a máscara do mesmo CEP preserva o endereço inteiro. A limpeza ocorre na edição do campo, quando o CEP normalizado difere do anterior; não é um efeito genérico sobre qualquer atualização do endereço. Assim, o CEP preferido pode continuar preenchendo um formulário vazio, e um endereço completo fornecido explicitamente ao formulário mantém seus campos. A fixture simula essa escolha pelo proprietário do estado; não adiciona um seletor de endereços ao produto.

Falha da consulta de CEP continua permitindo preenchimento manual. Uma consulta posterior preenche apenas campos vazios. A guarda existente ignora respostas de outro CEP, mesmo quando o transporte entrega a resposta depois do cancelamento; esses resultados também não devem substituir a preferência de CEP confirmada. A correção não altera essas guardas.

Regressões sintéticas, em `src/components/site/checkout-delivery-address.test.ts`:

- mesmo CEP com outra máscara preserva todos os campos e não agenda consulta adicional;
- CEP diferente limpa inclusive número/complemento antes da resposta, e a nova consulta não os restaura;
- preferência preenche o formulário ainda vazio; endereço completo escolhido explicitamente mantém número/complemento e campos manuais;
- consulta atual com falha, resposta antiga que ignora cancelamento e tentativa posterior não sobrescrevem o novo endereço manual nem salvam a preferência antiga.

Executar na raiz, com o executor de temporários do ambiente:

```powershell
node --import tsx --test src/components/site/checkout-delivery-address.test.ts src/features/shipping/checkout-quote.test.ts src/features/orders/checkout-draft.test.ts
```

A fixture usa o componente real em viewport de 390 px, com consultas de CEP sintéticas e controladas. Bloqueia requisições inesperadas; não usa conta, dados reais, banco, pedido, pagamento ou transportadora. Sua validação é funcional e não comprova publicação.

A auditoria anterior em checkout completo, com CSS do projeto, confirmou respostas de cotação obsoletas ignoradas após mudanças de crédito/CEP/quantidade, meta sintética de R$ 10 e frete local zero em Douradina com barra em 100%, sem overflow em 390 px. Seus recibos ficam em `D:/Codex-outputs/wimifarma-br/checkout-cep-atraso-2026-11-30/`; não representam preços ou disponibilidade atuais de produção.
