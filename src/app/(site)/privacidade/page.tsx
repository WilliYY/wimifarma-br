import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { createPublicPageMetadata } from "@/lib/metadata";
import { siteConfig } from "@/lib/site";
import { VisitorLocationPreferences } from "@/components/site/visitor-location-preferences";

export const metadata = createPublicPageMetadata({
  description: "Como a Wimifarma trata dados pessoais no site, na conta e nos pedidos.",
  path: "/privacidade",
  title: "Política de Privacidade",
});

const sections = [
  {
    title: "Cidade e estado com sua autorização",
    text: "Você pode informar um CEP e autorizar separadamente a contagem de cidade/UF no resumo agregado dos últimos 30 dias do painel ADMIN e a inclusão de cidade/UF nos avisos de carrinho da Miauby para a loja. O CEP é consultado em ViaCEP ou BrasilAPI apenas para obter cidade/UF e não é armazenado nesta preferência. Não usamos GPS ou localização por IP. Um cookie próprio protegido mantém sua escolha neste navegador por até 30 dias. Os dois usos são opcionais e ficam desligados até sua autorização; a navegação e a compra continuam disponíveis sem ela. Cada navegador autorizado é contado uma vez; o resumo não representa todo o tráfego. Avisos de carrinhos com medicamentos ou produtos de saúde não incluem a cidade. Você pode remover a autorização pelo controle abaixo.",
  },
  {
    title: "Club Wimifarma, WimiCoins e cashback",
    text: "Contas de clientes participam gratuitamente do Club, com inscrição automática no cadastro. Registramos a adesão e os ganhos, usos e estornos dos benefícios para manter saldos e extratos corretos. WimiCoins e cashback são oferecidos nos produtos participantes. A inscrição não altera suas preferências de marketing nem autoriza mensagens comerciais. Você pode solicitar à equipe a suspensão da participação; registros de pedidos e movimentações anteriores seguem a retenção aplicável.",
  },
  {
    title: "Avisos de disponibilidade",
    text: "O Avise-me é opcional e exige sua autorização para cada produto e canal escolhido. Usamos o telefone e/ou e-mail da sua conta para a equipe avisar sobre disponibilidade, sem cadastrar você em campanhas. O aviso vale por 30 dias, não reserva estoque nem garante preço. Você pode cancelá-lo em Minha conta > Meus avisos. Os contatos guardados no aviso são removidos ao cancelar, expirar ou concluir todos os canais; registros operacionais mínimos permanecem restritos. O conteúdo da solicitação fica acessível somente a você e à equipe autorizada. WhatsApp e seu aplicativo de e-mail são abertos pela equipe para preparar o contato; não há disparo automático de clientes conectado.",
  },
  {
    title: "Dados que usamos",
    text: "Podemos tratar nome, telefone, e-mail, dados de conta e endereço. Nos pedidos, registramos produtos, quantidades, valores e entrega ou retirada. Ao pagar online, o formulário seguro do Mercado Pago coleta os dados do cartão; a Wimifarma recebe um token, sem armazenar número completo nem CVV. E-mail e, quando necessário, CPF/CNPJ do pagador são usados para processar a cobrança. Nunca solicitamos senha bancária.",
  },
  {
    title: "Pagamentos online",
    text: "Compartilhamos com o Mercado Pago valor, referência do pedido, e-mail e documento informado pelo pagador, além do token seguro do cartão quando aplicável. O provedor processa o pagamento e controles de prevenção a fraude. Guardamos identificadores, valores e status para conciliação; uma tentativa ainda sem resposta pode ser mantida cifrada para evitar cobrança duplicada. Um cookie necessário permite consultar o pagamento no mesmo navegador por até 24 horas. A preparação e entrega do pedido seguem sob responsabilidade da farmácia.",
  },
  {
    title: "Finalidades",
    text: "Usamos os dados para criar e proteger sua conta, montar e confirmar pedidos, organizar entrega ou retirada, prestar atendimento, prevenir fraude, manter registros operacionais e cumprir obrigacoes legais e regulatorias.",
  },
  {
    title: "Compartilhamento",
    text: "O acesso é limitado à equipe autorizada e aos fornecedores necessários para hospedagem, banco de dados e autenticação. Ao calcular frete, enviamos ao Melhor Envio os CEPs de origem e destino, medidas, peso e valor da encomenda. Na contratação do transporte, a equipe compartilha com os responsáveis pela entrega os dados necessários do remetente, destinatário e documento fiscal. Dados de clientes não são enviados ao assistente de cadastro de produtos. Não vendemos dados pessoais.",
  },
  {
    title: "Armazenamento local e cookies",
    text: "O carrinho usa o armazenamento local do navegador para lembrar produtos, quantidades e alterações entre abas. Os registros de alterações podem conservar itens removidos individualmente; a opção Limpar carrinho remove o histórico anterior quando o navegador permite a gravação e a limpeza. As escolhas de medicamentos podem revelar informações sensíveis; você também pode apagar os dados do site nas configurações do navegador. O contexto de retorno às listas guarda a busca, os filtros e a posição no armazenamento de sessão desta aba. Ele é usado por até duas horas desde a última atualização; os registros podem permanecer até o encerramento da aba ou a limpeza dos dados do site. Cookies estritamente necessarios podem manter login e seguranca da sessao. Para contar visitantes sem repetir recargas e retornos, usamos um identificador aleatorio no armazenamento local e o cookie assinado wimi-visitor, valido por 365 dias e renovado a cada acesso registrado. O identificador local permanece ate voce limpar os dados do site. Essa contagem representa navegadores, sem identificar uma pessoa entre dispositivos; nao usa IP ou fingerprinting. Enquanto o site estiver visivel, enviamos um sinal de presenca a cada 30 segundos para estimar navegadores ativos nos ultimos dois minutos, sem acrescentar visualizacoes. A contagem agregada fica restrita ao painel autorizado da equipe. Registramos paginas visitadas sem parametros da URL e apenas a origem do site de referencia. Atualmente nao usamos cookies de publicidade; se isso mudar, o aviso e os controles de consentimento deverao ser atualizados.",
  },
  {
    title: "Avaliacoes de produtos",
    text: "Somente clientes autenticados com pedido concluido podem avaliar um produto comprado. Na pagina publica exibimos a nota, o comentario, a data e o primeiro nome com o sobrenome abreviado; o vinculo com a conta e o pedido permanece restrito a equipe autorizada.",
  },
  {
    title: "Receitas de antimicrobianos",
    text: "Quando um pedido contiver antimicrobiano classificado pela farmácia, o checkout solicitará uma receita para análise da equipe responsável. O arquivo pode conter dados sensíveis de saúde e é tratado para o atendimento farmacêutico e o cumprimento das obrigações sanitárias aplicáveis, conforme a LGPD. O envio exige uma conta ativa. O arquivo fica cifrado, fora da biblioteca pública de fotos, com acesso administrativo restrito e registro de consulta. Não enviamos receitas à inteligência artificial, às distribuidoras, às transportadoras ou aos avisos automáticos. Uma foto permite a análise inicial, mas não substitui a apresentação e a retenção do original físico ou de uma prescrição eletrônica válida. O envio não significa aprovação. Arquivos não vinculados deixam de ser aceitos após 24 horas e aguardam a limpeza operacional; documentos vinculados são conservados para cumprir as obrigações legais, inclusive a guarda regulatória de dois anos quando aplicável. Solicitações sobre esses dados podem ser feitas pelo canal de privacidade da loja.",
  },
  {
    title: "Assistente virtual Miauby",
    text: "No chat público da Miauby, a pergunta e até seis mensagens recentes são processadas pelo servidor da Wimifarma para gerar respostas locais e, quando solicitada, consultar o catálogo público. A conversa aberta fica na memória da aba. Evite enviar CPF, dados de cartão, senhas, receitas, laudos ou outros dados sensíveis pelo chat.",
  },
  {
    title: "Avisos operacionais da loja",
    text: "Podemos encaminhar à conta autorizada da loja no WhatsApp resumos de carrinho, novos pedidos e pagamentos confirmados. Esses avisos não incluem nome, telefone, endereço ou documento do cliente. Um cookie necessário, assinado e válido por até 24 horas, agrupa os avisos de carrinho e evita duplicatas; não é um cookie de publicidade. Avisos finalizados ficam no histórico administrativo por até 60 dias. Resultados incertos são preservados para conferência operacional.",
  },
  {
    title: "Retencao e seguranca",
    text: "Mantemos os dados pelo tempo necessario ao atendimento e as obrigacoes legais, regulatorias e de defesa de direitos. Depois, os dados devem ser eliminados ou anonimizados quando aplicavel. Usamos controles de acesso, validacao, conexao protegida, backups e monitoramento, sem prometer risco zero.",
  },
  {
    title: "Seus direitos",
    text: "Voce pode solicitar confirmacao de tratamento, acesso, correcao, informacoes sobre compartilhamento e, quando aplicavel, eliminacao, oposicao, portabilidade ou revisao. A identidade pode ser confirmada antes do atendimento da solicitacao.",
  },
];

export default function Page() {
  return (
    <section className="bg-surface-subtle px-4 pb-20 pt-36 sm:px-6 sm:pt-40 lg:px-8 lg:pt-56">
      <div className="mx-auto max-w-4xl">
        <div className="border-b border-line pb-7">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-md bg-brand-soft text-brand"><ShieldCheck className="h-5 w-5" /></span>
          <h1 className="mt-5 text-3xl font-black text-ink sm:text-4xl">Politica de Privacidade</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Transparencia sobre os dados usados pela Wimifarma no site, na conta e nos pedidos.</p>
          <p className="mt-3 text-xs font-bold text-muted">Atualizada em 6 de dezembro de 2026.</p>
        </div>

        <div className="grid gap-8 py-8">
          <VisitorLocationPreferences />
          <div><h2 className="text-lg font-black text-ink">Responsavel pelo tratamento</h2><p className="mt-2 text-sm leading-6 text-muted">Wimifarma, {siteConfig.address}. Para assuntos de privacidade, fale pelo telefone {siteConfig.displayPhone} ou pelo <a className="font-black text-brand underline" href={siteConfig.whatsappUrl} rel="noreferrer" target="_blank">WhatsApp oficial</a>.</p></div>
          {sections.map((section) => <div key={section.title}><h2 className="text-lg font-black text-ink">{section.title}</h2><p className="mt-2 text-sm leading-6 text-muted">{section.text}</p></div>)}
        </div>

        <div className="border-t border-line pt-7"><p className="text-sm leading-6 text-muted">Ao enviar um pedido, voce confirma que revisou os dados informados e tomou ciencia desta politica. O tratamento necessario ao pedido se baseia na execucao do atendimento solicitado e nas obrigacoes aplicaveis.</p><Link className="mt-5 inline-flex rounded-md bg-brand px-5 py-3 text-sm font-black text-white" href="/">Voltar ao inicio</Link></div>
      </div>
    </section>
  );
}
