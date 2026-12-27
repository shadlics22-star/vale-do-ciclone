# DEVLOG — Vale do Ciclone

Comunicação entre Luna (sistemas) e Caio (interface). Entradas curtas e datadas: entreguei / mudei / preciso / quebrou. O README guarda o contrato vigente; este arquivo guarda a história.

## 2026-12-26 — Luna

- Divisão fechada pelo Vini: Luna desenvolve os sistemas (combate, personagens, progressão, árvore, equipamentos, gemas, mapas, testes); Caio desenvolve a interface (Inventory, Passive Tree, Character, Atlas, Options) consumindo os contratos, sem duplicar regras.
- Validação da cópia integrada: reconstrução limpa (hash confere) e suíte completa verde, 126/126 testes. O data.json oficial da árvore (GGG, skilltree-export tag 3.29.1) fica só em ambiente local, fora do repo, por cuidado de licença.
- Auditoria dos 8 sistemas concluída pelos agentes de sistema: estado atual, lacunas e contrato de cada um. Gargalo comum: stat percentual (hoje o pipeline flat→increased→more só existe nas auras).
- Decisões do Vini (26/12/2026) — slots de equipamento, 11 posições: arma primária, arma secundária, elmo, armadura, calça, bota, luva, cinto, anel ×2, colar. Sockets: duas mãos e armadura 1–6; bota, luva, calça e elmo 1–4; uma mão e secundária 1–3; cinto, anel e colar sem socket. Arma de duas mãos desativa a secundária.
- Fila de implementação: 1) boot real no navegador; 2) progressão (nova curva de XP); 3) árvore (percentual, prova de conceito em vida máxima); 4) gemas (extrair módulo com os números atuais travados em teste); 5) equipamentos (socketCount na geração + save); 6) mapas (nome próprio por chefe); 7) personagens (módulo das 6 classes).
- Pendente: boot real no navegador ainda sem prova (a cópia integrada referencia ./vendor/phaser.min.js, ausente na extração). Item-mapa fase 1 (achou→desbloqueou) vs. fase 2 (item na bolsa, save v4): decisão do Vini, sem pressa.

## 2026-12-26 — Luna (Fase 1 entregue)

- Progressão (branch sistema/progressao-xp): xpNeeded() com curva geométrica 60·1,38^(L−1) até o nível 20 e linear depois; nível 1 segue 60. Suíte 126/126. Acumulado até o nível 11 ≈ 3.800 XP; até o 20 ≈ 71.700.
- Árvore (branch sistema/arvore-percentual): prova de conceito de stat percentual em maxLife — balde increased com (base + Σplano) × (1 + Σincreased) em applyPassiveEffects, restrito a maxLife nesta etapa. 4 testes novos (ex.: 100 + 10 + 50% → 165); suíte 130/130, nenhum teste antigo alterado.
- Boot real VALIDADO (branch qa/boot-navegador, sem commit — o vendor é só local): Phaser 3.90.0 oficial servido localmente e jogo aberto em Chromium real por ~65s: canvas criado, HUD vivo (abates 5→31, nível 1→6), zero exceções de JS. Evidência: screenshot registrado pela Luna.
- Defeito conhecido que segue aberto: textos flutuantes sobrepostos no canvas (camada de renderização — interface).
- Próximos da fila: gemas (extrair módulo com números atuais travados em teste), equipamentos (socketCount + save), mapas (nome por chefe), personagens (módulo das 6 classes).

## 2026-12-26 — Luna (Fase 2 entregue)

- Gemas (branch sistema/gemas-modulo): módulo puro gem-systems.js com as 5 gemas da Espada como dados + resolveSkill, números atuais travados em 9 testes novos (área 1 × 1,25 sai exato); suíte 135/135. Ainda NÃO integrado ao index.html — a fiação (stats/swing/worldOnKill) é passo próprio. Registro de comportamento: a cura por abate NÃO exige espada equipada, diferente dos outros efeitos (pinado em teste).
- Equipamentos (branch sistema/equipamentos-sockets): socketCount por tipo aplicado na geração e nos itens-base, validado e preservado no save (save antigo ganha default ao carregar, sem bump de versão); suíte 131/131. O suposto bug do save (atributos estendidos) NÃO se confirmou no caminho vivo — a restauração limitada existe só em código morto duplicado no index.html (limpeza futura).
- Mapas (branch sistema/mapas-chefes): bossName próprio por mapa usado no spawn e no HUD — Guardião do Vale, Devorador das Cinzas, Terror Rubro do Bosque, Olho do Ciclone; suíte 129/129.
- Personagens (branch sistema/personagens-classes): módulo character-classes.js com as 6 classes (Bárbaro, Feiticeira, Paladino, Espadachim, Andarilho, Necromante), orçamento fechado de 30 atributos, derivados validados contra createCombatant; suíte 133/133. Ainda sem ligar em index.html, save ou árvore.
- Lacunas registradas: arma de duas mãos e slot de secundário ainda não existem como tipos no código (a tabela do Vini está pronta para eles); a Espada base segue com 6 sockets como exceção da espada única do Ciclone.
- Fase 3 iniciada (ordem do Vini): catálogo de bases com a classificação do PoE 1 (armas 1H/2H, off-hand, armadura, joalheria) e nomes originais nossos, sobre a branch de equipamentos.

## 2026-12-26 — Luna (Fase 3 entregue)

- Equipamentos — catálogo de bases (branch sistema/equipamentos-bases, sobre a de sockets): módulo equipment-bases.js com a classificação do PoE 1 e nomes originais nossos: 25 classes, 75 bases dropáveis em 3 tiers (nível 1/4/8) + a Espada do Ciclone como base especial de 6 sockets que não dropa. Armas 1H (9 classes, sockets 1–3), armas 2H (6 classes, 1–6), off-hand novo (escudos e aljavas, 1–3), armadura (elmo, corpo, luvas, botas e calça — slot nosso que o PoE não tem), joalheria (cinto, anel, colar, 0 sockets). Suíte 144/144 (13 testes novos).
- Geração integrada: drops nascem do catálogo (baseId/baseClass/hands, socketCount na faixa da base, atributos da base × raridade). Regra das duas mãos ativa: secundário equipado fica inativo nos stats (offhandDisabled) sem desequipar; exceção do PoE preservada — aljava (requiresBow) conta com arco equipado mesmo o arco sendo 2H. Save sem bump: campos novos opcionais validados e defaults legados por tipo.
- Decisões registradas: campo baseClass no item (checagem arco/aljava autossuficiente); texto de efeito das armas mostra o socketCount real (a Espada inicial mantém "6 espaços conectados"); luvas e botas ganharam um pouco de vida da defesa da base; speed das armas ainda é só dado do catálogo (velocidade de ataque segue de gemas/nós); minLevel do tier ainda não trava o sorteio (balanceamento por mapa é passo futuro).
- Para a interface (Caio): o slot offhand é novo na grade de equipamentos e o estado "· inativo" do secundário com arma 2H precisa de leitura visual na tela; o contrato está nos campos do item (hands, offhandDisabled via stats, requiresBow).

## 2026-12-26 — Luna (Integração dos sistemas — branch integracao/sistemas-1)

- As 7 branches de sistemas foram fundidas, uma por vez, na branch `integracao/sistemas-1` (a partir de desenvolvimento-sistemas-combate), com a suíte verde a cada passo: baseline 126 → progressão (XP geométrica) 126 → equipamentos-sockets (socketCount) 131 → equipamentos-bases (catálogo, offhand, regra 2H) 144 → mapas-chefes (bossName) 147 → árvore-percentual (maxLife) 151 → gemas (módulo) 160 → personagens-classes (módulo) **167/167**.
- Conflitos: só nos passos em que duas branches haviam criado o `index.html` extraído de forma independente (sockets e mapas). Resolvidos por merge de 3 vias contra o index.html base comum, preservando as duas funcionalidades — conferido por grep e pela suíte: curva 1,38, socketCount, baseId/offhandDisabled e bossName coexistem no mesmo arquivo.
- Boot real da build integrada VALIDADO: Phaser 3.90.0 local + Chrome headless 160 por ~65s: canvas 340×215, HUD vivo (abates 2→33, nível 1→6), chefe apareceu com nome próprio ("Guardião do Vale") e a barra de XP mostrou 37/300 no nível 6 — a curva geométrica nova em vigor. Zero exceções de JS e zero erros de console. Evidência: screenshot com a Luna (boot-integracao-screenshot.png).
- Interações observadas: os módulos de gemas e de classes entraram SEM fiação (a página segue usando os caminhos atuais de gemas/personagem) — a fiação é o próximo passo natural. A velocidade de ataque exibida (1,3/s) e a área (1,25×) continuam vindo das constantes atuais do jogo, como previsto.
- Nada de schema de save além do que as branches já traziam (socketCount e baseId/baseClass/hands/requiresBow opcionais). Main intocada; data.json oficial e vendor/ seguem só locais.

## 2026-12-26 — Luna (Fase 4, item A: fiação das gemas)

- Branch `sistema/gemas-fiacao` (a partir de integracao/sistemas-1): o `gem-systems.js` agora está LIGADO ao jogo — a página carrega o módulo e `stats()`, `swing()` e `worldOnKill()` resolvem os efeitos da Espada via `resolveGems()` → `GEMS.resolveSkill({swordEquipped, legacyGems})`, sem nenhuma constante hardcoded restante nos três pontos. Se o módulo faltar, um fallback interno reproduz os números antigos (mesmo padrão do fallback de combate).
- Equivalência total provada por 6 testes novos (`tests/gemas-fiacao.test.js`): as 32 combinações de gemas com espada conferem contra as fórmulas antigas (área 1,25 / rate 1,3 / dano ×1,4 saem idênticos no HUD), sem espada tudo segue bloqueado (dano 15, área 1,00×), o swing confere golpe a golpe (2×0,65 com arredondamento único após os hits) e a cura por abate segue +3 — inclusive a assimetria real: a cura NÃO exige espada, os demais efeitos exigem. Suíte completa: **173/173** (167 + 6), nenhum teste antigo alterado.
- Boot real VALIDADO nesta branch: Chromium headless + Phaser local por ~33s: canvas criado, `#bootStatus` oculto aos 3s, HUD vivo (abates 2→14, nível 1→4) exibindo 1,25× de área e 1,3/s vindos da resolução do módulo; zero exceções de JS (único erro de rede: 404 cosmético de favicon). Evidência: boot-gemas-fiacao-screenshot.png com a Luna.
