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
