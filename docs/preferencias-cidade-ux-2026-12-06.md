# Preferência opcional de cidade — 06/12/2026

O rodapé e a página do carrinho oferecem o link **Compartilhar minha cidade (opcional)** para `/privacidade#preferencias-de-cidade`. A animação original das 128 bolhas do rodapé permanece preservada. A navegação, o carrinho e a compra continuam disponíveis sem autorização.

O formulário usa dois controles independentes, inicialmente desligados: contagem de cidade/UF no resumo agregado do painel ADMIN e inclusão de cidade/UF no aviso de carrinho da Miauby enviado à loja. Carrinhos com medicamentos ou produtos de saúde não podem incluir a localização no aviso. Essa restrição é aplicada pelo serviço do servidor, não pela escolha do navegador.

O CEP é informado explicitamente e usado pelo endpoint apenas para descobrir cidade/UF via ViaCEP ou BrasilAPI. O componente não consulta geolocalização, GPS ou IP, não escreve em localStorage/sessionStorage e não guarda CEP na preferência. Após salvar, o campo de CEP é esvaziado. Com uma cidade já autorizada, deixar o CEP vazio conserva a cidade e permite alterar somente os consentimentos, inclusive revogação parcial. Um cookie próprio HTTPOnly, controlado pelo servidor, mantém a preferência por até 30 dias.

O componente consulta `GET /api/visitas/localizacao` ao abrir a página, sem escrever autorização. `POST` envia somente `{postalCode?, analytics, cartAlert}` após a ação **Salvar preferência**; CEP é obrigatório na primeira autorização e omitido quando a cidade atual é mantida. Quando os dois controles estão desligados, salvar usa `DELETE`, sem exigir CEP. **Remover autorização** também usa `DELETE`. Mensagens acessíveis indicam sucesso ou erro; uma falha não produz confirmação falsa de remoção. Mesmo quando a leitura inicial falha, o usuário pode tentar remover a autorização. HTTP 409 pede uma nova consulta por recarga, sem repetição automática de escrita. Solicitações têm limite de espera e os controles ficam desabilitados durante a operação.

O dashboard consulta `getVisitorLocationSummary(prisma)` somente para ADMIN. Mostra até dez cidades e o total de navegadores com autorização ativa no período de 30 dias. Cada navegador entra uma vez; esse resumo não estima a localização dos demais visitantes e não representa todo o tráfego. A falha dessa consulta é isolada e exibe indisponibilidade, preservando o restante do painel, sem fabricar contagem zero.

## Verificação

Testes sintéticos do formulário em navegador real: estado inicial sem consentimento ou escrita, CEP obrigatório ao autorizar, separação das finalidades, limpeza do CEP, ausência de persistência no navegador, remoção sem CEP, falha de remoção e remoção após falha da consulta inicial. Os testes do dashboard cobrem ADMIN, exclusão de outros perfis e isolamento da falha do resumo.

Comando dirigido: `node node_modules/tsx/dist/cli.mjs --test src/components/site/visitor-location-preferences.test.ts src/features/analytics/dashboard-page.test.ts`. Os endpoints de teste são simulados; não há consultas de CEP, dados reais, mensagens externas ou alteração de produção.

Build, migração, segurança do endpoint e implantação pertencem à integração da tarefa. Aprovação dos testes locais de interface não comprova publicação.
