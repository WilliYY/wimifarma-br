# 15 - Cashback por produto

## Crédito excepcional autorizado pelo proprietário — 12/11/2026

O operador com acesso privado ao servidor pode lançar um crédito pontual expressamente autorizado pelo proprietário com `scripts/grant-owner-cashback.ts`. A operação identifica um cliente ativo pelo nome e e-mail exatos, exige um único ADMIN ativo vinculado à auditoria do proprietário e mantém o lançamento, o saldo e a auditoria na mesma transação. O crédito fica disponível na carteira para uso em compra.

Use as variáveis `OWNER_CASHBACK_CUSTOMER_EMAIL`, `OWNER_CASHBACK_CUSTOMER_NAME`, `OWNER_CASHBACK_AMOUNT_CENTS` e `OWNER_CASHBACK_OPERATION_KEY` no ambiente privado. Defina uma chave opaca e estável por autorização. Rode `tsx scripts/grant-owner-cashback.ts` primeiro para conferir o saldo projetado, depois execute com `--commit=<chave>`. A simulação seguinte deve confirmar `already_applied` com o mesmo lançamento. Registre a evidência no atendimento privado. A rotina fica fora das rotas públicas e administrativas.

## Política atual de seleção e taxa — 02/11/2026

O lojista definiu cashback de compra de **1%**, somente nos produtos escolhidos manualmente por comportarem o benefício na margem. Não foi informado um limiar numérico, e o sistema não presume margem suficiente pela classe do medicamento, pelo nome ou pelo preço. Novos produtos começam sem cashback; a seleção automática de genéricos/similares descrita no histórico de 23/10 foi encerrada.

Habilitar cashback nas APIs de criação/edição, módulo Cashback ou lote grava 100 pontos-base, mesmo se o produto desabilitado ainda tiver taxa legada diferente. Taxa explícita incompatível é recusada. A validação de taxa específica de cashback é separada da validação genérica usada pelos WimiCoins; não se altera a fórmula histórica, a taxa dos pontos ou o bônus de avaliação.

A seleção anteriormente habilitada é preservada; isso não comprova uma nova auditoria da margem. A normalização dos percentuais legados habilitados usa plano versionado, hash, ADMIN ativo, CAS, locks e auditoria, sem ativar outros itens. Preços, estoque, classificação, WimiCoins, pedidos e carteiras permanecem fora da operação. Estado de execução e evidências em [138](138-fidelidade-catalogo-e-reconferencia.md). Os contratos e exemplos anteriores abaixo permanecem como histórico, sem autorizar uma nova ativação automática por classe.

## Genéricos e similares, inclusive com receita — 23/10/2026

O lojista aprovou cashback de compra de **1%** em medicamentos classificados explicitamente como `MEDICINE` + `GENERIC` ou `SIMILAR`, incluindo receita comum e antimicrobianos classificados. Essa decisão substitui a exclusão geral de medicamentos com receita descrita no histórico abaixo. Controlados, receita pendente e Farmácia Popular continuam excluídos; nomes, categorias e segmentos comerciais não substituem a classificação confirmada.

Novos produtos classificados recebem o padrão habilitado/100 pontos-base; uma escolha explícita ADMIN prevalece. O cadastro novo oferece classificação ADMIN e acompanha esse padrão até a primeira edição do checkbox ou percentual. Alterar nome, marca ou EAN invalida a classificação e a receita do novo cadastro. Produtos existentes preservam sua configuração até alteração auditada; atualizar uma cotação não ativa benefícios nem reescreve pedidos.

Painel, filtros e checkout usam a mesma elegibilidade, rejeitando JSON incompleto ou com campos extras. O checkout relê a classificação sob bloqueio e congela a taxa/valor líquido por unidade. Saldo exige cliente autenticado, pedido concluído e pago; visitante não recebe crédito retroativo. Liquidação, cancelamento, estorno, unidades faltantes e resgates mantêm seus contratos e idempotência. WimiCoins e bônus de avaliação **não** foram ampliados para receitas.

Não há selo promocional público de cashback em produto com receita. A separação entre cálculo financeiro e divulgação pública observa a restrição do art. 59 da [RDC 44/2009](https://bvsms.saude.gov.br/bvs/saudelegis/anvisa/2009/rdc0044_17_08_2009.pdf); não altera a conferência farmacêutica nem as regras de fotos e compra.

### Ativação auditada dos cadastros existentes

`scripts/configure-medicine-cashback.ts --source-commit <SHA>` gera somente plano de leitura dos produtos ativos elegíveis que precisam de ajuste. O plano registra ID, GTIN, versão e configuração anterior. Aplicar exige arquivo revisado, SHA-256, ADMIN ativo e a mesma versão de código; expira em 15 minutos. Todos os itens são revalidados e atualizados por `updateCatalogBulk` em uma única transação, com locks e auditoria por produto. Conflito reverte todo o plano; resposta incerta exige inspeção antes de repetir. Somente `cashbackEnabled` e `cashbackRateBps` mudam: preços, markup, estoque, ofertas, classificação, saldos e snapshots históricos permanecem intactos.

Validação: `npm.cmd run test:cashback`, regressões de lote/planejamento e `scripts/audit-medicine-cashback.ts`. A auditoria real aceita exclusivamente o banco vazio `wimifarma_br_chat5_cashback_rx_qa_20261023` com `CASHBACK_RX_AUDIT=synthetic-only`, verifica JSONB, plano, crédito/estorno e rollback. Não executar fixtures em produção. Preparação de código ou plano não comprova ativação: registrar a execução e a leitura posterior separadamente.

Conferência desta alteração: 51 testes de cashback/checkout, 261 gerais, 485 de segurança e 108 de fornecedores aprovados; lint, TypeScript, build e Prisma validate aprovados. Auditoria PostgreSQL com fixtures sintéticas confirmou elegibilidade JSONB, plano de três itens, crédito de R$ 0,20 e estorno único, snapshot e rollback; banco QA removido. Revisão independente concluída sem achados pendentes após correções. Auditorias npm completa e de produção registraram **um alerta moderado em `fast-uri`, zero high/critical**; nenhuma dependência foi alterada. Evidência operacional privada em `outputs/familias-catalogo-chat5-2026-10-23/cashback-rx-validacao/`.

Atualização de 22/10/2026: lista compacta de 100 por página, seleção de até 50 elegíveis, revisão e aplicação em massa com controle de versão. Respostas incertas não são repetidas automaticamente. Contrato em [97](97-operacao-admin-e-etapas-whatsapp.md).

Atualização de 20/10/2026: crédito por unidade faltante tem carteira própria, sem alterar percentuais promocionais. Restituições parciais acumuladas evitam devolução dupla; ganhos das unidades faltantes são anulados. Contrato em [92](92-creditos-por-itens-faltantes.md).

## Escopo

Solicitado em 2026-09-10: percentual inicial de 2%, editavel por produto, exibicao em reais na vitrine e saldo do cliente no header e perfil. Produtos existentes permanecem desabilitados. Nenhum saldo inicial ou avaliacao ficticia e criado.

## Regra implementada

Atualizacao aprovada em 2026-09-14: bonus por avaliacao e resgate no checkout em `docs/16-cashback-avaliacoes-resgate.md`. Esse contrato substitui apenas a antiga restricao de resgate online abaixo; registros historicos preservam o contexto da entrega original.

- ADMIN habilita e altera cashback pelo modulo Cashback ou pelo formulario de produto. MANAGER e STAFF nao alteram percentuais. Mudancas de restricao do produto podem desabilitar a elegibilidade.
- Percentuais entre 0,01% e 100%, armazenados em pontos-base inteiros (2% = 200). Nao existem campanhas adicionais, vencimentos ou faixas de percentual nesta etapa.
- Cashback incide no preco unitario vigente, promocional quando houver, sem frete. Arredondamento por unidade ao centavo mais proximo, multiplicado pela quantidade. R$ 20,00 x 2% = R$ 0,40; tres unidades de R$ 9,99 x 2% = R$ 0,60.
- Após os descontos de cashback e WimiCoins, o valor líquido de cada item é distribuído entre suas unidades, com diferença máxima de um centavo. O resto é preservado antes do arredondamento unitário: 20 unidades de R$ 10,25 com desconto total de R$ 0,01 e taxa de 2% geram R$ 4,19. A correção de 14/10/2026 vale para novos snapshots; pedidos históricos e bônus por avaliação mantêm suas regras.
- No checkout, aumentar o carrinho preserva o valor de cashback explicitamente escolhido, sem ampliar o desconto automaticamente. O subtotal limita o desconto; trocar a conta ou atualizar o saldo exige nova seleção. A seleção de WimiCoins continua sendo invalidada por alterações do carrinho.
- Exige cliente autenticado e ativo no momento do pedido. Email, telefone e IDs enviados no corpo nao transferem o beneficio para outra conta. Pedidos de visitantes nao acumulam nem recebem credito retroativo.
- Produtos com receita ou Farmacia Popular ficam inelegiveis, mantendo atendimento humano.
- Pedido recebe snapshot imutavel de percentual e valor em cada item e total. Alteracoes futuras no produto nao mudam pedidos ja registrados.
- PENDING: valor previsto, nao liberado. CREDITED: somente pedido COMPLETED e paymentStatus PAID, confirmados pela equipe. O site nao processa pagamentos nem considera o checkout como pagamento aprovado.
- CANCELED/REFUNDED anulam pendencias (VOIDED) ou estornam creditos (REVERSED). Repetir a acao nao gera nova movimentacao. NONE identifica pedidos sem cashback, inclusive os anteriores a esta mudanca.
- Credito e estorno atualizam saldo, total ganho liquido de estornos, lancamento e auditoria na mesma transacao da alteracao do pedido. `eventKey` unico por pedido/evento reforca idempotencia. O update do pedido mantem bloqueio de linha antes da liquidacao.
- Resgate online, saque, transferencia, vencimento, devolucao parcial e lancamentos manuais nao fazem parte desta entrega. A interface informa que resgate online esta indisponivel. Nao reduzir saldo por fora do livro de transacoes.

## APIs

- `GET /api/cashback?q=&page=1&enabled=true`: ADMIN, lista paginada de 24 produtos, total, produtos ativos habilitados e valor pendente agregado. Sem registros pessoais.
- `PATCH /api/cashback/produtos/[id]`: ADMIN, `cashbackEnabled`, `cashbackRateBps` e `expectedUpdatedAt`; revisao concorrente retorna 409; auditoria atomica.
- `POST/PATCH /api/produtos`: mesmos campos opcionais, somente ADMIN. Ausencia preserva valores em atualizacoes antigas. Produto restrito nao aceita ativacao.
- `GET /api/minha-conta/cashback`: CUSTOMER ativo, somente sessao atual, saldo, pendente e ultimos 20 lancamentos, snapshot RepeatableRead e cache privado/no-store.
- `POST /api/cashback` legado retorna 405 apos autenticacao; o antigo endpoint criava lancamentos sem atualizar saldo. Nenhum consumidor foi encontrado. GET nao retorna mais `customer: true`, evitando exposicao desnecessaria de dados e hash de senha.

## Configuracao rapida no painel (2026-09-11)

- Lista com duas colunas a partir de 1280 px e uma coluna nas telas menores, 24 itens por pagina, busca e filtro de habilitados preservados.
- Cada produto tem checkbox para ativar/desativar, seletor de 2%, 3%, 5%, 10% e percentual personalizado entre 0,01% e 100%. Sao atalhos de edicao, nao novas campanhas. O valor em reais por unidade aparece junto do seletor.
- Alteracoes salvam diretamente, sem modal, mantendo somente uma gravacao em andamento. Checkbox, percentual e revisao so mudam apos confirmacao valida do servidor; conflitos e respostas incertas recarregam a lista antes de permitir nova gravacao. Nenhuma repeticao automatica de PATCH.
- Respostas vazias, HTML, JSON invalido ou incompleto nao exibem sucesso nem o erro tecnico `Unexpected end of JSON input`. Sessao expirada, limite de requisicoes e indisponibilidade recebem mensagens proprias. GET/PATCH capturam falhas inesperadas e devolvem JSON 503, com codigo de erro nos logs sem corpo da requisicao ou credenciais.
- A captura reportada identifica falha de leitura de JSON; a causa original da resposta vazia nao foi confirmada nos logs disponiveis. Testes reproduzem retorno vazio 500, conflito 409 e retorno vazio 200 apos gravacao para cobrir a recuperacao sem duplicar alteracoes.
- Auditoria isolada de interface: `node scripts/cashback-panel-audit.mjs` com rota temporaria `/qa-cashback` renderizando `CashbackPanel` (removida antes do build). Fixtures interceptadas pelo Playwright, sem dados reais; cobre controles, revisoes, falhas, filtros, paginas e 320/390/768/1440/1920 px. `scripts/cashback-audit.ts` valida a persistencia dos controles com banco descartavel e autenticacao real de teste.

### Evidencias da correcao

- 75 testes unitarios, ESLint e TypeScript aprovados. Auditoria mock aprovada com nove tentativas de alteracao e cinco larguras, sem transbordamento ou erros de JavaScript.
- Auditoria integrada aprovada em PostgreSQL 17 descartavel: ADMIN altera 2,5% e checkbox; demais perfis bloqueados; revisoes concorrentes retornam 200/409; credito, estorno e rollback preservados. Loja e perfil conferidos por Playwright.
- Testes nao ativaram cashback nem criaram clientes/pedidos em producao. Banco descartavel, tunel e servidor de desenvolvimento encerrados apos a auditoria.
- Em 2026-09-12, build otimizado e `prisma:validate` concluidos com saida 0; `git diff --check` aprovado. `npm audit --audit-level=moderate` continua com os tres alertas altos preexistentes em `prisma`, `@prisma/config` e `deepmerge-ts`; nenhuma dependencia nova ou atualizada.
- Publicacao em 2026-09-12: codigo `77374b4` recebido no servidor, imagem app construida e container recriado sem migration. Health/home HTTP 200, APIs GET/PATCH sem sessao HTTP 401 com JSON; app healthy, zero reinicios e zero erros nos logs apos a troca. Persistencia autenticada foi validada no ambiente descartavel, sem gravacoes de teste em producao.

## Sessao antiga e recuperacao (2026-09-14)

- Causa confirmada da captura: PATCH retornou 503 em 2026-09-14 11:41:09 UTC; PostgreSQL registrou violacao de `AuditLog_userId_fkey` porque o identificador da sessao administrativa nao existia em `User`. A transacao reverteu o produto; GET continuava retornando 200, dando a impressao de erro exclusivo do cashback.
- O callback JWT agora confere existencia, status ativo e perfil atual de ADMIN/MANAGER/STAFF no banco antes de liberar a sessao. Token legado ou usuario excluido/desativado perde acesso; mudanca de perfil usa o valor atual. Sem associar por email, recriar usuario temporario ou remover autoria da auditoria. Fluxo CUSTOMER/Google permanece separado.
- Painel identifica 401 como sessao expirada/revogada, oculta dados antigos, bloqueia controles e oferece `Entrar novamente`. Ha botao `Atualizar lista`; erros transitorios permitem nova consulta manual. Nao repete PATCH automaticamente.
- `scripts/cashback-panel-audit.mjs` passou com 10 alteracoes simuladas, falhas GET/PATCH, cinco larguras e sem erros JavaScript. Monta fixture exclusiva em `/qa-cashback` e remove em finally; nenhum fixture entra no build.
- `scripts/cashback-audit.ts` passou com autenticacao real e PostgreSQL descartavel: tokens legados/excluidos/desativados 401, alteracao de role imediata, persistencia ADMIN, concorrencia 200/409, snapshot, credito/estorno unico, rollback e interfaces de loja/perfil. Nenhuma gravacao de teste em producao.
- Publicado em `21ee388`: push e pull fast-forward concluidos, imagem Docker construida e somente app recriado, sem migration. Home/health HTTP 200, API de cashback anonima HTTP 401 JSON e admin anonimo HTTP 307 para `/login`. Container `running healthy restarts=0`, sem erros nos logs desde a inicializacao em 2026-09-14 17:07:02 UTC.
- Chrome do lojista confirmou redirecionamento de `/admin/cashback` para `/login`; pagina deixada aberta para novo acesso com administrador persistido. Gravacao autenticada validada apenas no banco isolado, sem testar alteracoes comerciais em producao. Bateria final: 91 testes, lint, build, typecheck, Prisma validate e npm audit aprovados, zero vulnerabilidades. Banco descartavel, tunel, servidor e rota temporaria de QA removidos/encerrados.

## Banco e publicacao

Migration aditiva `20260910193000_product_cashback`: campos Product/Order/OrderItem, enum de estado, chave unica nullable de evento e indice cliente/estado. Constraints SQL protegem faixa e valores nao negativos. Valores antigos permanecem desabilitados/NONE/zero, lancamentos antigos preservados.

Antes de publicar: confirmar regras, backup PostgreSQL com permissoes restritas, testar restore/listagem do backup, construir imagens app/tools, executar `docker compose --profile tools run --rm migrate` e atualizar app. Nao executar seed. Rollback do app pode preservar campos adicionais; nao apagar lancamentos nem executar down migration sobre saldos reais.

## Validacao reproduzivel

- `npm.cmd test`: calculo, arredondamento, elegibilidade, estados e idempotencia logica.
- `npm.cmd run audit:cashback`: apenas banco descartavel `cashback_test` em `127.0.0.1:55439` e app local (padrao `http://127.0.0.1:3010`); nunca producao. Usuarios sinteticos com senha aleatoria, limpeza em finally.
- Auditoria cobre autenticacao, isolamento, percentuais, concorrencia, snapshot, visitante, pedido pago/concluido, estorno, rollback e interface em 320/390/768/1440 px. Capturas em `artifacts/cashback-audit`, nao versionadas.
- Executar lint, typecheck, build, prisma:validate e auditoria de dependencias antes da entrega. Registrar o resultado efetivamente observado, sem inferir sucesso apenas por artefato de build.

## Evidencias de 2026-09-10

- As 11 migrations foram aplicadas com sucesso em PostgreSQL 17 descartavel, incluindo a migration de cashback.
- 73 testes unitarios aprovados; ESLint, TypeScript e validacao Prisma aprovados.
- Build otimizado Next.js concluido com codigo de saida 0. A tentativa adicional de iniciar `next start` local foi bloqueada pelo ambiente de ferramentas; a auditoria de navegador foi executada no servidor de desenvolvimento com banco isolado, nao em producao.
- Auditoria integrada aprovada com login real de teste para ADMIN/MANAGER/STAFF/CUSTOMER, visitantes, concorrencia, estorno unico, rollback transacional e isolamento entre clientes.
- Playwright: configuracao de 2,5% persistida, campo de novo produto iniciado em 2%, R$ 0,50 exibido em produto de R$ 20 e saldo real do fixture no header/perfil. Sem overflow do documento em 320/390/768/1440 px e sem erros de pagina.
- `npm audit`: permanecem 3 alertas altos na cadeia dev `prisma -> @prisma/config -> deepmerge-ts`; nenhum novo pacote. Nao executado downgrade automatico. Pendencia ja registrada em `docs/06-pendencias.md`.

## Publicacao em 2026-09-11

Atualizacao de interface em 2026-09-21: botoes e setas do percentual avancam 1 ponto percentual. Digitacao aceita centesimos (ex.: 2,35%). Persistencia em basis points, limites e regras financeiras permanecem os mesmos. Detalhes em `docs/21-seo-marketing-e-referencias.md`.

- Codigo `bd557db` enviado ao GitHub e recebido via fast-forward no servidor. Imagens Docker app e migrate construidas com saida 0.
- Backup pre-migration validado por `pg_restore --list`: `/home/ubuntu/backups/wimifarma-br/pre-cashback-20260910T230913Z.dump`, SHA-256 `dc9bc91989f5690a649d499307e5285df79cb6c8ae6fe58844d682bce016e56f`.
- Migration aplicada e app recriado. Antes/depois: 2 produtos, 0 pedidos, 0 contas, saldo agregado zero; 0 produtos ativados automaticamente.
- Smoke publicado: home, saude e busca HTTP 200; APIs administrativas e carteira sem login HTTP 401; container healthy, zero reinicializacoes. Busca do produto existente retornou `cashbackEnabled=false` e `cashbackRateBps=200`.
- Banco PostgreSQL descartavel, tunel SSH, servidor local e capturas temporarias encerrados/removidos. Nenhum cliente ou pedido ficticio foi criado em producao.

## Preservação da taxa inativa — 04/12/2026

Ao editar produto com cashback desativado, o formulário envia a opção desativada e preserva a taxa armazenada. O valor de 1% é enviado quando o ADMIN habilita o benefício, conforme a política vigente. A regressão de navegador verifica a gravação de uma descrição e a habilitação explícita em um catálogo sintético.
