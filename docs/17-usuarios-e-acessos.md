# Usuarios Wimifarma

## Acesso à lista completa — 02/12/2026

As telas Criar ADM e Criar colaborador mantêm sua criação e listagem de equipe por perfil. Ambas oferecem o atalho **Ver todos os usuários** para `/admin/usuarios`, exclusivo de ADMIN. O diretório reúne clientes e equipe, incluindo bloqueados e cadastros sem login anterior; vínculos explícitos entre User e Customer aparecem uma única vez. O padrão continua Todos os perfis/Todos os status, com busca e navegação de 20 pessoas por página. O texto da tela explicita esse alcance e a paginação para evitar confundir a primeira página ou uma lista de equipe com todos os cadastros. Não há alteração de permissões, dados retornados, criação de contas ou auditoria.

Auditoria de 23/10/2026: a troca de senha considera a credencial local do User explicitamente vinculado, mesmo quando o Customer antigo ainda não tem hash. Validação antes da escrita, revalidação transacional de vínculo/ativo/hashes, CAS e rollback impedem sobrescrita concorrente. O painel recebe somente `hasPassword`; Google-only continua sem senha administrativa local. Falhas inesperadas retornam 503 com diagnóstico fixo sem dados privados. Contrato e evidências em [101](101-auditoria-funcional-e-acessos.md).

Navegação de 22/10/2026: menu diário reduzido, Fretes/Pagamentos em configurações recolhidas e cofre sem atalho. Rotas e permissões permanecem; cofre continua exclusivo ADMIN, cifrado e sem cache. Contrato em [97](97-operacao-admin-e-etapas-whatsapp.md).

## Conferência do botão Sair — 29/10/2026

Não foi encontrado defeito funcional: os formulários mobile e desktop de `site-header.tsx` usam a ação de servidor `signOut({ redirectTo: "/" })`. Não houve alteração de autenticação, cookies, permissões ou política do carrinho.

Nova regressão `site-header-logout.test.ts`: dez cenários do cabeçalho real, clique em 320 px e Enter em 1536 px, CUSTOMER/ADMIN/MANAGER/STAFF com ou sem cliente vinculado, inclusive cabeçalho compacto. Verifica alvo de pelo menos 44 px, chamada com destino `/`, retorno visual a visitante, remoção de nome/saldos/atalho administrativo e descarte de consultas de cashback/Club com seus componentes reais. Relógio controlado avança 61 segundos após sair, além de disparar eventos de foco/benefícios, para detectar polling residual. A ação de autenticação é simulada nesta fixture de navegador.

Dois testes separados exercitam Auth.js instalado com JWT e segredo exclusivamente sintéticos: sessão existente antes, recusa sem CSRF, redirecionamento e expiração do cookie com HttpOnly/Secure/SameSite. Não comprovam expiração natural do JWT nem integração completa de Next Server Actions com o proxy. Os 12 testes novos passaram; 13 testes existentes de sessão/rota também passaram antes do reforço do relógio. ESLint e typecheck aprovados, sem dependência nova.

Conferência pública em jar anônimo independente: sessão null antes/depois, POST sem CSRF recusado e POST com CSRF válido redirecionando para `/` com HTTP 302. Não há cookie de sessão a expirar nesse contexto; Auth.js retorna antecipadamente quando não existe token. Não foi encerrada sessão real nem criado cliente/pedido. A verificação do formulário com conta autenticada de produção permanece fora desta rodada; evidências em `outputs/busca-campanhas-botoes-2026-10-29/`.

## Ranking e histórico — 04/10/2026

Pessoas e acessos oferece filtro de mês e ordenação por gasto ou quantidade, preservando os controles de acesso. Somente pedidos `COMPLETED` + `PAID`, vinculados legitimamente ao cliente e sem OnlinePayment de ambiente teste, entram no ranking. Mês considera a criação do pedido em `America/Sao_Paulo`, início inclusivo/fim exclusivo. Sem mês, usa todo histórico. Não é relatório fiscal, nem saldo a receber.

O botão `Ver histórico de compras` consulta `/api/admin/pessoas/{id}/compras`, exclusiva de ADMIN, sem dados de cartão, telefone ou endereço. Paginação de 20 e mesma exclusão de testes; detalhes incluem itens e total. Pedidos pendentes/cancelados aparecem com estados explícitos, mas não aumentam gasto elegível no ranking. Respostas privadas, filtros validados, SQL parametrizado, sem escrita ou alteração de permissões.

`/admin/miauby` e `/api/admin/miauby` são exclusivos de ADMIN. MANAGER e CUSTOMER não podem consultar histórico, enviar testes ou configurar alertas; página e API autorizam no servidor. O menu usa a mesma matriz. Contrato em `30-miauby-whatsapp-comercio.md`.

## Padrao de acesso rapido ao painel (2026-09-23)

- O cabecalho publico exibe o atalho textual **Painel admin** para `/admin/dashboard` no celular, tablet e desktop. Desde 2026-09-25, no desktop ele integra o cartao da conta, abaixo do nome/saldo; no celular ocupa a largura do grupo de controles.
- A visibilidade e calculada no servidor com `canAccessAdminRole` e `adminRoutePermissions["/admin/dashboard"]`: ADMIN, MANAGER e STAFF. Visitantes, CUSTOMER e perfis desconhecidos nao recebem o atalho.
- Reutilizar sempre a permissao da rota de destino; nao criar uma lista paralela de perfis nem conceder acesso pela simples exibicao do botao. As rotas administrativas continuam validando a sessao e suas permissoes no servidor.
- Preservar os acessos a Minha conta, carrinho e Sair, a logo oficial e a altura do cabecalho. O atalho tem texto visivel, icone decorativo e foco por teclado, sem menu adicional ou JavaScript novo.
- Implementacao: `src/components/site/site-header.tsx`. Ao alterar o cabecalho, conferir contas internas com e sem cadastro de cliente vinculado, alem de clientes comuns e visitantes.
- Em telas abaixo de 480px, Minha conta usa um icone com nome acessivel para manter todos os controles dentro da tela; saldos permanecem na pagina da conta e reaparecem no cabecalho a partir de 480px, em duas linhas. Entre 768px e 1023px a logo ocupa 128px e o formulario de busca pode encolher (`min-w-0`), preservando espaco para digitar e para os controles.
- Padrao visual dos perfis internos (2026-09-25): cartao branco com borda discreta, foto/nome/saldo e atalho vermelho integrado. Carrinho e Sair ficam centralizados verticalmente com o cartao; Sair usa icone com nome acessivel e tooltip. O layout da conta comum permanece igual e nao recebe o cartao administrativo nem o atalho.

- Ajuste de 13/10/2026: cartão interno com 176px no tablet e 192px no desktop; área da conta com 56px para acomodar nome e os dois saldos sem sobreposição. O cartão completo permanece dentro da altura disponível do cabeçalho. Conta comum vinculada usa 64px para acomodar as três linhas. WimiCoins mostram somente quantidade no cabeçalho, sem equivalente em reais ou dica de conversão; cashback continua em reais. Logo, permissões, atalho, carrinho e saída preservados.

- Símbolo de WimiCoins no cabeçalho: moeda dourada decorativa de 10 × 12px antes da quantidade, com desenho próprio inspirado em moedas de videogame. O SVG é oculto de tecnologias assistivas e não altera o saldo, a conversão ou a altura da linha.

### Validacao do atalho

- Ajuste de 13/10/2026 (`b8d4e1d`): 21 cenários CUA com cabeçalho real e dados sintéticos (visitante, CUSTOMER e ADMIN vinculado; 320/390/480/640/768/1024/1440px), sem corte de saldos, controles fora da tela ou alteração de altura entre perfis. Build/tipos, ESLint dirigido, `git diff --check`, 282 testes de segurança e auditoria de produção sem vulnerabilidades aprovados.
- Publicação somente da aplicação, com imagem anterior preservada como `wimifarma-br-app:header-rollback-20261013`. App e PostgreSQL saudáveis, zero reinícios e health200. Sessão real conferida em320/390/480/768/1440px: WimiCoins500 sem equivalente em reais, cashback separado e Painel admin preservado, sem transbordamento. Sem alteração de dados, credenciais, proxy ou banco.

- Ajuste de 2026-09-25: `node scripts/header-access-audit.mjs` aprovado em 70 cenarios, acrescentando 1280, 1536 e 1920px e verificacoes geometricas do alinhamento entre cartao, carrinho e Sair. Inclui ausencia do atalho no HTML de visitantes, CUSTOMER e perfil desconhecido. `npm.cmd run typecheck`, ESLint dos arquivos alterados e `git diff --check` aprovados.
- `node scripts/header-access-audit.mjs` apos o build: 49 cenarios aprovados (visitante, CUSTOMER, ADMIN, ADMIN com cliente vinculado, MANAGER, STAFF e perfil desconhecido; larguras 320, 360, 390, 640, 768, 1024 e 1440px).
- A auditoria renderiza o componente real com sessoes sinteticas: verifica visibilidade, destino, foco de teclado, Minha conta/Sair, altura constante, controles dentro da tela e largura util da busca. Nao acessa banco ou envia requisicoes externas.
- `node node_modules/tsx/dist/cli.mjs --test src/features/auth/customer-session.test.ts`: 3 testes aprovados, incluindo rebaixamento e bloqueio de acesso. `node node_modules/eslint/bin/eslint.js .`, `npm.cmd run build` (incluindo tipos) e `git diff --check` aprovados; JavaScript inicial da home permanece 206 kB.
- Arquivos: cabecalho, ajuste de largura em `site-search.tsx`, auditoria acima, este contrato, `docs/10-layout-e-experiencia.md`, `docs/07-historico-de-decisoes.md` e lembrete em `AGENTS.md`. Sem migration ou alteracao de contas/permissoes/dados comerciais.

## Contrato aprovado em 2026-09-16

- `/admin/usuarios` e `GET/PATCH /api/admin/pessoas` exigem ADMIN; nunca enviam senha, hash, documento, subject Google ou token.
- Lista paginada de 20 pessoas, busca por nome/email, filtros de perfil/status, hierarquia e ultimo login bem-sucedido. Nao rastreia visitantes anonimos ou presenca online.
- Ranking por valor efetivamente pago (`Order.totalCents`, apos descontos, incluindo entrega) ou numero de pedidos: somente COMPLETED + PAID, excluindo cancelados e reembolsados. Compras de convidado nao sao atribuidas por mera coincidencia de email.
- Perfis ADMIN, MANAGER, STAFF e CUSTOMER. A mudanca exige confirmacao explicita na tela e auditoria atomica no banco. Sem exclusao de pessoas/historico.
- User.customerId e um vinculo opcional, unico e explicito com Customer. A mesma pessoa aparece uma vez, preservando pedidos, avaliacoes e carteira.
- Google concede privilegios somente com email verificado, subject correspondente e vinculo administrativo criado por ADMIN. Sem promocao automatica por email ou dominio. Uma sessao antiga de cliente precisa de novo login Google para assumir novos privilegios.
- Token guarda identidade do cliente separada do ID administrativo. Roles e bloqueios sao relidos do banco. Democao Google volta ao cliente; sessao administrativa por senha perde acesso ate novo login.
- Contas promovidas pelo Google usam um marcador nao autenticavel no campo passwordHash. Senha de cliente nunca desbloqueia esse acesso administrativo; Google continua obrigatorio. Contas locais promovidas mantem senha protegida e sincronizada entre os dois cadastros.
- Alteracoes administrativas usam advisory lock transacional comum, inclusive o endpoint antigo de bloquear/reativar. Revalidam o ADMIN dentro da transacao, impedem auto-rebaixamento/auto-bloqueio, perda do ultimo ADMIN e atualizacao com versao antiga.
- Login `adm / adm` permanece removido. Nao ha senha publica ou bypass de producao.

## Carrinho

O painel continua nao modal: pagina rolavel, sem backdrop bloqueador. Clique fora fecha pelo Radix com animacao lateral de 300ms; foco por teclado fora nao fecha automaticamente. Escape, X e links internos continuam fechando. Movimento reduzido respeitado.

## Publicacao e validacao

Migration aditiva `20260916120000_user_customer_access`. Fazer backup verificado antes de aplicar. Testar autenticacao, revogacao, concorrencia, ranking, isolamento e layout com dados sinteticos no banco descartavel. Promocao inicial do proprietario somente apos conferir o cadastro Google solicitado, em transacao auditada. MFA aplicativo permanece pendente; proteger a conta Google com verificacao em duas etapas.

## Evidencias locais

Atualização de segurança de 05/10/2026: Google não associa implicitamente uma conta por e-mail quando existe senha local sem subject Google. A vinculação precisa de comprovação explícita futura; contas já vinculadas ao mesmo subject continuam válidas. JWT de cliente/staff verifica versão privada da credencial; trocar senha revoga sessões anteriores, e tokens antigos sem versão exigem login novamente. Nenhuma versão/hash aparece na Session pública. Contrato e regressões em `42-revisao-de-seguranca.md`.

- `npm test`: 97 testes aprovados; build com lint/TypeScript e `prisma validate` aprovados; `npm audit --audit-level=moderate`: zero vulnerabilidades.
- `scripts/users-access-audit.ts`: API reservada, versao antiga rejeitada, promocao/rebaixamento/bloqueio Google, preservacao da identidade de cliente, concorrencia de dois administradores e ranking financeiro aprovados.
- Playwright: edicao de perfil e telas 320/390/768/1440 sem overflow ou erros JS; carrinho fecha por clique fora e Escape, permite rolar/navegar e respeita movimento reduzido.
- `ops/grant-google-admin.sql` testado com rollback: identidade errada rejeitada, repeticao idempotente e vinculo Google-only unico.
- QA usa banco descartavel em `127.0.0.1:55439/cashback_test`, servidor `127.0.0.1:3010` e o mesmo `AUTH_SECRET` sintetico nos dois processos. Nunca copiar a chave de producao para o teste.
- O retorno `void` de `pg_advisory_xact_lock` precisou de cast para `text` para ser desserializado pelo Prisma; a transacao e o lock foram preservados.
- Backup anterior a publicacao validado em `/home/ubuntu/backups/wimifarma-br/pre-users-release/20260917T013857Z`. Snapshot financeiro anterior: zero pedidos, avaliacoes e carteiras.

## Evidencias de producao

- Publicado o commit `49cff39` em 2026-09-16 (2026-09-17 UTC), com build app/tools, aplicacao das duas migrations aditivas e recriacao do app. Nova execucao confirmou 13 migrations sem pendencias.
- Container `wimifarma-br-app` saudavel e `/api/health` com HTTP 200. Sem sessao, `/admin/usuarios` redireciona para `/login` (307) e `/api/admin/pessoas` retorna 401.
- Cadastro Google do proprietario conferido e promovido em transacao auditada (`OWNER_GOOGLE_ADMIN_GRANTED`). Leitura posterior confirmou ADMIN ativo, vinculo com o cliente original e acesso Google-only. Nenhuma senha publica foi criada.
- A sessao antiga nao ganha privilegios automaticamente: o proprietario deve sair e entrar novamente pelo Google. O login interativo real permanece a conferir pelo titular; o fluxo de sessao Google foi validado com identidades sinteticas no ambiente isolado.
- Playwright anonimo em producao, nas larguras 390/1440, confirmou abertura da cesta e fechamento por clique fora, sem overflow horizontal ou erros JavaScript. Testes locais tambem cobrem Escape, rolagem, navegacao e movimento reduzido.
- Banco de QA sem fixtures ao encerrar; servidor local, tunel SSH e container descartavel encerrados. Nenhum dado financeiro real foi alterado para validacao.
- Cuidado operacional: manter verificacao em duas etapas na conta Google; MFA proprio da aplicacao continua pendente.
