# Fork kw

Este diretório guarda as construções do fork `pedrinhopagan/kw-code` sobre o T3 Code. Elas **devem sobreviver a todo update do T3**. Ao resolver conflito, nunca descarte código daqui nem de uma região `kw:`.

O fork roda como frontend personalizado. O app instalado (`t3code-nightly-bin`) carrega `apps/web/dist` em **View → Use Custom Frontend…**, e o servidor continua sendo o do nightly. Por isso só mudanças em `apps/web` têm efeito; mudanças em `apps/server` ou `packages/` não chegam ao app.

## Regras

1. Código novo do fork vai em `apps/web/src/kw/<feature>/`. Arquivos daqui importam o T3 pelo alias `~/` e arquivos da mesma feature por `./`.
2. Arquivo do T3 só recebe o ponto de encaixe mínimo (um import, uma prop, um mount), sempre entre marcadores:
   - TS: `// #region kw:<feature>` … `// #endregion kw:<feature>`
   - JSX: `{/* #region kw:<feature> */}` … `{/* #endregion kw:<feature> */}`
   - `kw:imports` agrupa os imports de módulos `~/kw/...`.
   - Região vazia (abre e fecha sem nada entre elas) marca uma linha do T3 removida de propósito.
3. Toda linha adicionada ou removida em arquivo do T3 fica dentro de uma região. O `check-regions.mjs` confere isso.
4. A branch `kw/custom-frontend` é **um único commit** sobre a tag nightly que corresponde ao app instalado.

## Features

| Feature                    | Pasta em `kw/`              | O que faz                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Pontos de encaixe no T3                                                                                                             |
| -------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `branch-actions`           | `branch-actions/`           | Bloco "Branch e base" no painel da thread: pull e push para a base por um agente Codex no terminal; arquiva a thread depois do merge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `ChatView.tsx`, `ThreadDetailsPanel.tsx`, `threadDetailsItems.ts` (+ teste), `useChatTerminalActions.ts` (retorna o id do terminal) |
| `thread-goal`              | `thread-goal/`              | Objetivo da thread no topo do painel, com salto até o pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `ThreadDetailsPanel.tsx`, `speech/readAloudHighlight.ts` (`revealTimelineMessage`)                                                  |
| `compact-with-prompt`      | `compact-with-prompt/`      | Ctrl+Enter e botão: compacta e depois envia a mensagem; o `/compact` leva o texto sem imagens e com as skills só pelo nome (`sol-loop` em vez de `$sol-loop`), e a mensagem completa vai na fila                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `ChatComposer.tsx`, `useComposerSend.ts`, `ChatView.logic.ts` (`forceCompact` em `planComposerTurn`)                                |
| `context-meter`            | `context-meter/`            | Medidor de contexto no rodapé do composer; mostra a capacidade do modelo antes da primeira resposta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `ChatComposer.tsx` (prop `contextWindow`), `ChatView.tsx`                                                                           |
| `composer-footer-layout`   | —                           | Rodapé do composer: ferramentas à esquerda, ações à direita; os controles de fala saem do grupo da direita (`composerSpeechControls`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `ChatComposer.tsx`                                                                                                                  |
| `thread-tagger`            | `thread-tagger/`            | Seletor para marcar outras threads como contexto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `ChatComposer.tsx` (`attachThreadContextRefs` extraído do drop)                                                                     |
| `assistant-choices`        | `assistant-choices/`        | Chips com as opções que o assistente ofereceu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `MessagesTimeline.tsx`                                                                                                              |
| `handoff-model-pick`       | `handoff-model-pick/`       | Clique no modelo da linha de handoff para usá-lo no composer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `V2LifecycleRow.tsx`, `ChatView.tsx` (`TimelineContexts` no lugar de `WorkspaceMutationIdContext`)                                  |
| `reset-credit-banner`      | `reset-credit-banner/`      | Aviso de crédito de reset disponível                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `ChatView.tsx`                                                                                                                      |
| `sidebar-project-clusters` | `sidebar-project-clusters/` | Agrupa threads do mesmo projeto em grupos recolhíveis na barra lateral, com adiar e acordar o grupo inteiro; em Ativas e Trabalhando os grupos ficam acima das threads soltas, em ordem fixa guardada no navegador (novo grupo entra por último, grupo encerrado sai da ordem), e o menu do grupo move para cima ou para baixo                                                                                                                                                                                                                                                                                                                                           | `Sidebar.tsx`, `Sidebar.logic.ts` (marcador `project:`), `sidebar/SidebarListMarkers.tsx` (exporta `SortableSidebarMarker`)         |
| `sidebar-icon-dock`        | `sidebar-icon-dock/`        | Projetos fixados como ícones no topo da barra lateral, estilo essenciais do Zen: "Sem projeto" fixo à esquerda; clique abre thread nova com o modo padrão do projeto (ou volta à aberta), com lápis no ícone enquanto o rascunho tem texto (o rascunho do ícone não vira linha na lista) (rascunho vazio fecha ao sair dele) e check verde com borda quando conclui; só fica no ícone se for enviada no checkout atual, e enviada ou movida para worktree vira thread comum; Ctrl+clique abre thread independente, botão do meio arquiva (settle); ícone apagado quando não há thread aberta. Fixar pelo menu do projeto ou arrastando uma thread; guardado no navegador | `Sidebar.tsx` (menu do projeto `kw-dock-pin`/`kw-dock-unpin`)                                                                       |
| `panel-scripts`            | `panel-scripts/`            | Lista de scripts do projeto no painel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `ProjectScriptsControl.tsx`                                                                                                         |
| `provider-order`           | `provider-order/`           | Arrastar os ícones de provedor no seletor de modelos muda a ordem deles e, por consequência, a dos favoritos e dos atalhos Ctrl+N; guardado no navegador                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `ModelPickerContent.tsx`, `ModelPickerSidebar.tsx`                                                                                  |
| `html-system-browser`      | —                           | Link para `.html` abre no navegador padrão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `ChatMarkdown.tsx`, `chat/MarkdownFileLink.tsx`                                                                                     |
| `thread-details-layout`    | —                           | Painel sem os blocos Usage, Context e Lineage; divisórias mais visíveis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ThreadDetailsPanel.tsx`, `threadDetailsItems.ts` (+ teste), `ThreadDetailsBlocks.tsx`, `ThreadDetailsSection.tsx`                  |

Para listar os encaixes atuais:

```bash
grep -rn "#region kw:" apps/web/src --include=*.ts --include=*.tsx | grep -v "apps/web/src/kw/"
```

## Protocolo para agente de IA resolvendo conflito

Durante `git rebase`, **"ours" é o T3 novo e "theirs" é o commit do fork**. Não use `--ours`/`--theirs` no arquivo inteiro.

1. Conflito em arquivo de `apps/web/src/kw/`: o T3 não tem esses arquivos; fique com a versão do fork.
2. Conflito em arquivo do T3:
   - fora das regiões `kw:`, aceite o T3 novo;
   - reaplique cada região `kw:` do fork sobre o código novo, adaptando nomes que o T3 renomeou ou mudou de lugar;
   - nunca apague uma região nem perca uma mudança do T3 fora dela.
3. Se o T3 mudou uma linha que o fork copiou para dentro de uma região, leve a mudança para a cópia. Os casos atuais:
   - os controles de fala em `composerSpeechControls` (`ChatComposer.tsx`);
   - o corpo do drop de threads em `attachThreadContextRefs` (`ChatComposer.tsx`);
   - a chave `sidebarListItemsKey` (`Sidebar.tsx`);
   - a expressão `compactBeforeSend` (`ChatView.logic.ts`);
   - o `onOpen` e o `openInEditorMenuLabel` do link de arquivo (`ChatMarkdown.tsx`).
4. Se o ponto de encaixe sumiu (componente removido ou fluxo refeito), procure o equivalente no T3 novo. Se não houver, pare e pergunte ao dono do fork antes de remover a feature.
5. Rode a validação abaixo antes de `git rebase --continue`.

## Atualizar para um nightly novo

```bash
git fetch origin --tags
v=$(pacman -Q t3code-nightly-bin | awk '{print $2}' | sed 's/_/-/; s/-[0-9]*$//')
base=$(git describe --tags --abbrev=0 --match 'v*nightly*')
git reset --soft "$base" && git commit -m "feat(web): fork kw"
git rebase --onto "v$v" "$base"
```

Use a tag do app instalado, não o `main` do T3: o frontend precisa falar o mesmo protocolo do servidor que o app traz. O `rerere` fica ligado (`git config rerere.enabled true`) para reaproveitar resoluções já feitas.

## Validação

```bash
node apps/web/src/kw/check-regions.mjs "$(git describe --tags --abbrev=0 --match 'v*nightly*')"
cd apps/web
vp run typecheck
vp test run --project unit src/components/chat/threadDetailsItems.test.ts src/components/ChatView.logic.test.ts src/components/Sidebar.logic.test.ts
vp build
```

Depois do build, recarregue o app para ele ler o `apps/web/dist` novo.

## Salvar

A branch `kw/custom-frontend` é um único commit sobre a tag do nightly. Depois de validar, junte a mudança a esse commit e envie ao fork pelo remoto `fork` (SSH):

```bash
git add -A apps/web && git commit --amend --no-edit
git push --force-with-lease fork kw/custom-frontend
```

Este checkout é uma worktree de `/mnt/data/Projects/t3code`, um clone parcial (`--filter=blob:none`): comandos que leem muitos arquivos antigos baixam o conteúdo sob demanda e podem demorar.
