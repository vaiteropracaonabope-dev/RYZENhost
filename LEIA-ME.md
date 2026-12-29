# ONZE Online

Futebol 3D em tempo real para duas pessoas. Cada lado controla um atleta de cada vez, com troca de jogador e movimentação dos companheiros pela IA. Partida 11 contra 11 com câmera de TV. O modo online usa o ritmo cadenciado.

## Iniciar

1. Extraia o ZIP inteiro e instale o Node.js 20 ou mais recente.
2. No Windows, execute **Iniciar-Windows.bat**. Em qualquer sistema, também é possível abrir o terminal na pasta que contém server.js e rodar os comandos abaixo.
3. Mantenha o servidor aberto e acesse **http://localhost:3000** no navegador. Use uma versão atualizada com WebGL 2.

```sh
npm ci --omit=dev
npm start
```

O jogo já vem compilado. A instalação inicial usa a internet para obter a biblioteca ws. Abrir ONZE.html diretamente como arquivo permite jogar contra a CPU. Para o online é necessário entrar pelo endereço do servidor.

## Jogar com outra pessoa

- Quem cria a sala escolhe **Online → Criar sala privada** e recebe um código de seis caracteres. O Aurora joga de vermelho e ataca para a direita.
- O convidado acessa o mesmo servidor, toca em **Online**, digita o código e usa **Entrar**. O Marítimo joga de branco e ataca para a esquerda. Um convite por link preenche o código automaticamente.
- **Buscar adversário** coloca duas pessoas na mesma partida pela ordem de chegada. A busca reúne apenas usuários conectados ao mesmo servidor.
- Para testar sozinho, abra duas janelas lado a lado. O indicador vermelho ou azul indica quem você controla. O Aurora dá a saída inicial. A saída é automática após 12 segundos sem ação.
- A pausa online abre as opções locais e a partida continua. Uma queda de conexão suspende a partida por até 25 segundos para a reconexão automática com a aba ainda aberta. Recarregar a página perde o identificador de retorno. Ao final, os dois podem votar em **Revanche**.

## Endereço da partida

Na mesma rede Wi-Fi, o anfitrião pode abrir o jogo pelo IP local de seu computador. Por exemplo, se o IP for 192.168.1.20, os dois acessam **http://192.168.1.20:3000**. O endereço localhost sempre aponta para o próprio aparelho. Use o endereço da rede ao copiar o convite para outro dispositivo. O firewall precisa permitir o acesso à porta na rede privada.

Para jogar pela internet, publique o projeto em um servidor Node.js com suporte a WebSocket. Ele serve o HTML e o caminho **/ws** na mesma porta. O projeto lê PORT e HOST, com padrão 3000 e 0.0.0.0. Um proxy reverso deve preservar o cabeçalho Host e encaminhar Upgrade e Connection para /ws. Use HTTPS em produção. O cliente seleciona WSS automaticamente. A rota GET /health retorna OK. Use uma única instância, pois as salas ficam na memória do processo. A publicação e um domínio público não estão incluídos.

O Dockerfile é opcional. Para usá-lo na pasta do projeto, execute os comandos abaixo.

```sh
docker build -t onze .
docker run --rm -p 3000:3000 onze
```

## Controles

| Tecla | Função |
| --- | --- |
| WASD ou setas | Direção da corrida e do passe |
| Shift | Acelerar |
| Espaço | Passe ou troca de jogador |
| J | Chute ou bote |
| K | Cruzamento ou salto para cabecear |
| C | Transmissão, tática ou campo |
| Esc | Configurações e saída |

No celular, use a tela deitada, o controle virtual e os botões à direita. As opções de qualidade, câmera e estádio são locais. O teste médico manual e a escolha do ritmo arcade ficam restritos à partida contra a CPU.

## Modelo

O GLB original fornecido está em **blender/low_poly_soccer_player.glb**. **Jogador.blend** contém a armadura e a pose ajustada. **Jogador.glb** é a exportação com pesos de pele. Os dois conservam a estampa de origem. Os escudos, os patrocinadores fictícios, os nomes e os números dos uniformes de jogo são aplicados pelo navegador. O motor gera as poses durante a partida. O GLB não contém clipes de animação gravados.

As três malhas em assets derivam do mesmo GLB, com 23.330, 4.432 e 1.678 triângulos. Os times compartilham a anatomia e o formato geral do rosto e do cabelo. Variam proporções, tonalidades, chuteiras, uniforme e numeração. Para regenerar os derivados no Blender 4.3, execute o procedimento abaixo em uma cópia do projeto. O gerador substitui os arquivos derivados.

```sh
cd blender
blender -b --factory-startup --python-exit-code 1 -P adaptar.py
blender -b Jogador.blend --python-exit-code 1 -P exportar.py
cd ..
npm ci
npm run build
npm test
```

## Implementação e limites

O servidor executa a física a 90 passos por segundo. Os clientes enviam direções e ações. O servidor decide posse, chutes, gols, colisões e atendimento e envia 30 quadros binários por segundo. Cada um ocupa 836 bytes antes dos cabeçalhos. O cliente suaviza posição, rotação e fase dos passos. O relógio é acelerado. Os 90 minutos de jogo equivalem a cerca de 4 minutos e meio com bola rolando.

Partidas são temporárias, sem contas nem ranking persistente. Não há 22 pessoas controlando cada atleta individualmente. As regras de reposição, impedimento e arbitragem são simplificadas. Há limitações de animação em contatos próximos. O desempenho depende da GPU e da conexão. A simulação gráfica em dois navegadores com renderização por software apresentou atrasos visíveis. Prefira aceleração gráfica habilitada e a qualidade Leve em aparelhos lentos.

## Créditos

[Low Poly Soccer Player](https://sketchfab.com/3d-models/low-poly-soccer-player-45270d99f19d45fab208a70d1929469f) de [PropShop™](https://sketchfab.com/syedabbas0815), sob [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). ONZE adiciona escala em metros, armadura, pesos, redução de geometria, uniformes, animação e integração WebGL. Consulte **licencas** para os créditos do modelo, bibliotecas e fontes.

## Narração em português brasileiro

Use Esc ou o ícone de pausa para escolher o volume da narração, ligar as legendas ou ouvir um exemplo. O som ambiente tem controle próprio. As chamadas são sintetizadas previamente e incorporadas ao HTML. Não é preciso instalar vozes no dispositivo.

A cabine acompanha os eventos da simulação, inclusive no WebSocket. Chutes, defesas e gols têm prioridade sobre comentários de construção da jogada. O comentário do placar muda com a situação do jogo. A seleção de frases é local, então os dois participantes podem ouvir variações diferentes.

O roteiro é original. Os clipes usam a voz sintética Faber em português do Brasil pelo Piper, com edição de tempo, altura e dinâmica. Não foram usadas gravações de PES ou eFootball.
Modelo e ficha técnica em https://huggingface.co/rhasspy/piper-voices/tree/main/pt/pt_BR/faber/medium

## Atualização 0.2.0
Separação iterativa por massa e impulso dos 22 atletas, inclusive coincidência de centros; colisão de bola contra postes/travessão usando varredura e raio real, desvio de chutes por corpos, prevenção de sobreposição no cliente e durante comemorações. Narração com prioridades, intervalos por evento, encadeamento de chamadas, compressor e redução automática do ruído de torcida. Consulte licencas/clubes-e-voz.md para licenciamento.

## Atualização 0.3.0
Joystick circular com zona morta, movimento diagonal limitado, corrida simultânea ao joystick, liberação no cancelamento de toque, botão de troca independente (Q no PC) e mensagens de retorno do servidor. Cada ação online tem sequência e confirmação, com fila curta para comandos próximos e antecipação de passe/chute ao receber a bola. Passes têm preparação mais rápida, aceleração/frenagem e rotação foram ajustadas e as poses interpoladas por velocidade, chute, salto, impacto e passada. Validação: teste de dois clientes online local, incluindo um navegador mobile com multitoque e confirmação de comandos.
