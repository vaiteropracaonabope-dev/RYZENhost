# SkyArena Online · Rio de Janeiro

## Começar

Extraia o ZIP inteiro. Com Node.js 18 ou mais recente e um navegador com WebGL 2, abra um terminal na pasta onde estão server.js e package.json.

```sh
npm install
node server.js
```

Abra http://localhost:3000. O mesmo servidor entrega o HTML, o terreno, os GLBs e as bibliotecas visuais e aceita o WebSocket em /ws. Para testar com duas pessoas, abra duas abas e entre no mesmo modo. A segunda aba ativa recebe outro piloto. Para jogar no celular na mesma rede, use o endereço IP do computador e a mesma porta, com acesso autorizado no firewall. Para parar, use Ctrl+C.

Mantenha as pastas models, world e vendor junto a server.js e index.html. As bibliotecas visuais e os dados da região estão no ZIP. As dependências de servidor vêm do npm.

## Voos

O jogo traz uma imagem real do Rio de Janeiro captada em 5 de agosto de 2024 pelo satélite Sentinel-2B. Abra `world/guanabara.jpg` para ver o recorte sem a interface. A cena está incluída no ZIP e não requer uma chave de API. A carta, o radar civil e o terreno usam esse mesmo recorte.

A área real tem 36,86 km por lado. As distâncias da interface usam a escala reduzida do jogo, de aproximadamente 1 para 3. O relevo foi adaptado do Copernicus DEM GLO-30. As pistas, prédios, árvores, água e nuvens são simulados. Esta edição serve para entretenimento e não para navegação aérea. Fontes e créditos em [world/FONTES.txt](world/FONTES.txt).

1. Selecione um avião que você possui. Abra **Voos** e escolha a origem e o destino. O mapa também permite selecionar o destino pelo ícone de pista. Use ⇅ para inverter os aeroportos, arraste para mover a carta e use + e − ou a roda do mouse para mudar a escala.
2. Escolha entre as quatro pistas de Santos Dumont, Jacarepaguá, Galeão e Campo dos Afonsos. Há 12 rotas direcionais. O planejamento mostra distância prevista, altitude de cruzeiro, duração estimada e prêmio.
3. Clique em **Decolar**. A saída da pista e a subida inicial são assistidas. No cruzeiro, pressione **P** ou toque em **AP** para alternar o piloto automático. Em modo manual, use W/S, as setas ou arraste o mouse. No celular, use o joystick e os comandos de velocidade.
4. Use **M** ou o botão de mapa para consultar sua posição. A simulação continua com a carta aberta. A seta no HUD indica o ponto de entrada da aproximação. Para fazer a aproximação manualmente até esse ponto, chegue a menos de 154 m dele, entre 55 e 245 m acima da pista de destino e com o nariz na direção da pista. A indicação na tela sugere uma altitude. Religue AP para que o avião conduza a navegação.
5. Aproximação final, toque e frenagem são automáticos. O servidor paga as moedas ao parar na pista. O diário guarda os últimos dez pousos e o total de voos concluídos. Esc ou o botão de hangar abandona o voo sem prêmio.

O voo usa física acessível, proteção de altitude e limites de região. Os controles não simulam sistemas completos de aeronaves. O modo civil é multiplayer e não tem armas. No menu, os ajustes permitem reduzir a qualidade, ativar o toque e inverter o eixo vertical.

## Arena e hangar

A Arena preserva o combate em uma área central da região, com estado de rede próprio. Use Espaço para atirar. Cada abate vale 100 moedas e cada anel vale 25. Os anéis voltam após 14 segundos. Esc permite sair após 4 segundos sem sofrer dano. Compre ou equipe os aviões no Hangar. Os dois modos compartilham saldo e inventário.

## Banco de dados opcional

Sem DATABASE_URL, os perfis ficam na memória do processo por até uma hora depois da desconexão e são apagados ao reiniciar. O banco pode ser conectado depois. A ativação não migra sessões anteriores.

1. Copie .env.example para .env na pasta de server.js. Em Linux ou macOS, use `cp .env.example .env`. No PowerShell, use `Copy-Item .env.example .env`.
2. Preencha DATABASE_URL com a URL de conexão de um banco PostgreSQL existente, seguindo as opções TLS indicadas pelo provedor. Exemplo local com dados fictícios:

```dotenv
DATABASE_URL=postgresql://usuario:senha@localhost:5432/skyarena
PORT=3000
MAX_PLAYERS=160
BOTS=3
```

3. Reinicie o servidor. O usuário do banco precisa de permissão para criar a tabela skyarena_pilotos na inicialização e consultar, inserir e atualizar registros. Se houver URL configurada e o banco não responder ao iniciar, o servidor informa a falha. Corrija a conexão ou deixe a variável vazia para usar o modo em memória.

São gravados nome, moedas, aeronaves, equipamento atual, abates, total de voos e histórico recente. O navegador guarda um identificador privado do perfil. Volte pelo mesmo navegador e endereço. A identidade é anônima, sem senha ou recuperação entre dispositivos. Limpar os dados do navegador pode impedir o acesso ao perfil. Não compartilhe o identificador ou o .env. Na internet, use HTTPS/WSS e autenticação de contas antes de oferecer compras com valor real.

## Rede

O servidor roda a 20 Hz. Cada cliente envia quatro bytes de controle. Cada modo recebe um pacote de 19 bytes por avião por atualização. O servidor valida controles, física, rotas, acertos e compras. O limite configurável de conexões inclui o menu. BOTS regula os alvos da arena de 0 a 12. O desempenho depende de GPU, rede e quantidade de pilotos. Para produção, meça a capacidade com carga real.

## Atualização Visual (SkyArena Cinematic)
A engrenagem aparece no menu principal e durante o voo. Os presets são alterados sem reconectar ao servidor.
- **Baixo:** água simples, sem sombras/bloom, visão 2.500 m, billboard a partir de 200 m.
- **Médio:** PBR com céu e reflexo ambiente, sombras 512², visão 6.500 m, billboard a partir de 600 m.
- **Ultra:** céu físico, PMREM, água reflexiva com Three.Water, bloom, sombras 2048², billboard a partir de 1.500 m.
- **Ultra Max:** sombras até 4096² (dependente do limite do dispositivo), PBR mais intenso, visão 15.000 m, billboard a partir de 3.000 m, mais partículas.
- Resolução interna 50%, 75%, 100% ou 125% (limitada à capacidade da GPU); HUD HTML continua na resolução nativa.
- Auto-otimização: amostra FPS a cada três segundos, reduz a resolução até 50%, depois bloom, sombras e reflexo dinâmico da água. A preferência original continua armazenada; mudar uma opção restaura a qualidade escolhida.
- O LOD remoto combina instâncias do modelo GLB completo, malha compacta intermediária e sprites gerados pelos modelos originais. O avião local continua 3D.
- As bibliotecas gráficas são Three.js r180 MIT, incluídas em vendor/. Nenhum asset remoto adicional é necessário.
- A lógica de servidor, mapas, física, economia, comandos e modelos GLB é a mesma da versão original. O desempenho real depende da GPU; 35/60 FPS não é garantido.

Arquivos novos: graphics.js e addons locais em vendor/. Os endpoints estáticos necessários estão na lista de permissão do server.js. Execute npm ci e npm start como antes. 

## SkyArena Mundo v3 — voo livre experimental
O botão **Mundo** no hangar abre modo separado no mesmo servidor Node. Arena e voo civil do Rio continuam intactos, incluindo multiplayer e economia. O voo livre mundial desta versão é **individual**, sem economia compartilhada e sem combate.
- Globo CesiumJS 1.128, renderer e assets locais, sem chave Cesium ion. Navegação por latitude/longitude e altitude, entre continentes e cruzando o antimeridiano. A malha e imagens Web Mercator cobrem até aproximadamente ±85°; a imagem mundial de fundo inclui as regiões polares, ainda não navegáveis nesta versão.
- O terreno utiliza mosaicos de altura Mapzen Terrarium (AWS Open Data), com LOD automático, amostragem a partir de tiles até zoom 10, e cache limitado. A imagem global de emergência vem do NASA Blue Marble. Fora do modo baixo, imagem Sentinel-2 2025 da EOX é carregada por tiles até o limite do preset. A aparência de prédios é apenas a fotografia da superfície, não fotogrametria nem modelagem individual.
- Clima consultado por posição no Open-Meteo; atualização em torno de dez minutos, antecipada quando houver deslocamento relevante, com intervalo mínimo. São estimativas de modelos atuais, não observações locais instantâneas. Nuvens 3D, chuva visual, flashes, deriva e turbulência aproximada são simulados de acordo com os dados. Se a fonte falhar, o HUD mostra a indisponibilidade; não transforma um clima fictício em clima observado.
- Botão Satélite exibe a imagem meteorológica regional: infravermelho GOES-East, GOES-West ou Himawari quando aplicável, ou precipitação IMERG (quase em tempo real, normalmente com atraso de horas). Horário da imagem é consultado na fonte. Não representa um radar de aviação real.
- Botão Configurações: avião, destinos, coordenadas, qualidade, velocidade do tempo, clima atual e auto-otimização. W/S controla motor, setas inclinam/movem, P pausa, M abre satélite, controles também por toque.
- O servidor permite somente URLs fixos e parâmetros validados para as fontes, limita requisições, tentativas e memória de cache; não baixa toda a Terra nem oferece proxy genérico. O cache não é persistido.
- O acesso gratuito EOX 2025 e Open-Meteo é reservado a projetos não comerciais conforme seus termos; não ativar monetização sem revisar licenças/serviços. As fontes podem ficar indisponíveis sem SLA. Não requer chave ou conta para este protótipo.
- Referências e créditos: CesiumJS Apache-2.0 (vendor/cesium/LICENSE.md), [NASA GIBS](https://worldview.earthdata.nasa.gov/), [EOxCloudless 2025](https://cloudless.eox.at/documentation/license) por EOX IT Services GmbH — dados Copernicus Sentinel modificados, CC BY-NC-SA 4.0; [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/); [Open-Meteo](https://open-meteo.com/en/docs). Inspirado no streaming de mundo do [Microsoft Flight Simulator 2024](https://www.flightsimulator.com/microsoft-flight-simulator-2024-faq/), sem uso de dados ou assets proprietários da Microsoft.
- Não há garantia de FPS ou fidelidade de simulador comercial. Testes de software não medem desempenho de GPU móvel. Não usar para navegação ou decisões meteorológicas.

## V4 — tráfego aéreo civil ADS-B
O modo Mundo consulta tráfego real de avião comercial via [adsb.lol](https://www.adsb.lol/docs/open-data/api), mantendo os demais modos inalterados. Sem chave, a API informa limite de 500 consultas/dia/IP. O SkyArena reserva no máximo 480 consultas/dia por processo/sessão persistida em arquivo local, compartilha respostas de uma célula geográfica por 45 segundos e respeita o Retry-After; em caso de limite ou falha, não inventa aeronaves. A consulta é feita somente enquanto a página está visível e a opção ligada. O servidor consulta uma pequena margem de cobertura e filtra por distância geodésica exata de 100 km do avião virtual. Nenhum número de voo, matrícula ou identificador real é mostrado; identificadores internos são efêmeros. Só categorias comerciais reconhecidas com indicativos de operação compatíveis e sem flags restritivas são exibidas. Isso não reproduz toda a aviação, nem pretende monitorar pessoas ou aeronaves específicas.
- Três modelos genéricos originais produzidos no Blender: jato de fuselagem estreita, jato largo e turboélice; tamanhos aproximados variam conforme o código do tipo. Não são réplicas exatas, não usam pinturas de companhias. Fontes editáveis em source/traffic e GLBs em models.
- Proximidade 3D por preset: 3 / 6,5 / 12 / 18 km; até 5 / 10 / 16 / 24 modelos simultâneos. Demais aeronaves dentro de 100 km viram ícones, com limite geral de 28–64. Aeronaves fora do raio ou vencidas são removidas/ocultadas.
- Direção, altitude, velocidade e razão vertical são calculadas a partir das informações recebidas. Movimento interpolado e previsão limitada a 30 segundos entre observações, com descarte após 90 s; inclinação estimada. O HUD mostra idade e fonte. Isso não é transmissão instantânea, não é radar de navegação e depende da cobertura do ADS-B.
- Créditos do conjunto de dados: adsb.lol, ODbL 1.0. Não inclui banco histórico nem dados de tráfego no ZIP. A API pública gratuita é best-effort, destinada aqui a uso não comercial. Não publicar ou monetizar comercialmente sem conferir termos da fonte.

## V5 — oito novos modelos individuais de tráfego
Modelos originais gerados via Python/bpy no Blender 4.3.2, com pintura neutra, dimensões externas aproximadas das fichas de referência e exportação GLB: A320neo, 737 MAX 8, A350-900, 787-9, A380-800, 747-8, CRJ900 e ATR 72-600 (hélices animadas).
A seleção segue o código público ICAO da aeronave, com variantes próximas escaladas, e os três modelos genéricos anteriores ficam como fallback. O limite do tráfego civil de 100 km, cache, cota, filtros e LOD não mudaram. Nenhum original CAD de fabricante ou pintura comercial foi incorporado. Os arquivos editáveis, referências, renders e validação das dimensões/triângulos estão em source/traffic/variants. Os modelos de tráfego não são os aviões pilotáveis do hangar.
