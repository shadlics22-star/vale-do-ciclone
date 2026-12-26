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
