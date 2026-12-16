# Handoff: botão "Prova em andamento" travado por prova offline antiga

Data: 14/12/2026. Autor: Felipe (investigação com Claude). Executor: bot OpenCode.
Base: `origin/main` (em 14/12 o último commit conhecido era `e773ed2`, de 09/12; dar fetch antes). O checkout local de `main` está 263 commits atrás e com arquivos modificados: não trabalhar nele, usar worktree a partir de `origin/main`.

## Problema

Na lista de simulados (`/simulados`), o botão principal do simulado com janela aberta aparece desabilitado, com o texto "Prova em andamento", para qualquer aluno que tenha uma prova offline com gabarito não enviado em qualquer outro simulado, de qualquer data.

Exemplo real: conta com prova offline do Simulado 6 iniciada em 10/08/2026 e nunca finalizada. Em 14/12, o botão do Simulado 2 · ENAMED 2027 (janela de 14 a 20/12) aparece travado para ela.

Tamanho em 14/12/2026: 1.555 alunos com pelo menos uma tentativa `offline_pending` vencida (2.747 tentativas). 106 deles com tentativa dos últimos 60 dias.

## Causa

Em `src/pages/SimuladosPage.tsx`:

- `useOfflineAttempt()` é chamado sem `simuladoId`, então devolve a tentativa `offline_pending` mais recente do aluno, de qualquer simulado, sem olhar o prazo (`effective_deadline`).
- `HeroCard` recebe `hasActiveAttempt={!!activeAttempt || (started && !finished)}`.
- `HeroCardActive` calcula `isBlocked = hasActiveAttempt && !alreadyStarted` e desabilita o botão.

Nada encerra tentativa offline vencida: `run_fase0_attempt_maintenance` só trata `attempt_type='online'`. Por isso a trava é permanente.

O banco não bloqueia o início: `create_attempt_guarded` e `create_offline_attempt_guarded` só olham tentativas do próprio simulado. A trava é só da tela.

## Comportamento esperado

Regra do botão principal (hero):

| Situação do aluno | Botão do simulado em destaque |
|---|---|
| Sem prova offline pendente | "Iniciar Simulado", habilitado |
| Prova offline pendente de **outro** simulado, com `effective_deadline` já passado | "Iniciar Simulado", habilitado |
| Prova offline pendente de **outro** simulado, ainda dentro do `effective_deadline` | "Prova em andamento", desabilitado (como hoje) |
| Tentativa em andamento **neste** simulado (online ou offline) | "Continuar Simulado" ou "Enviar gabarito" (como hoje, não muda) |

Faixa de aviso no topo da lista:

- Continua aparecendo sempre que houver prova offline pendente, vencida ou não, com o botão "Preencher agora" levando ao gabarito. O envio atrasado é aceito pelo banco (`submit_offline_answers_guarded` não checa prazo), então a faixa segue útil.
- Texto quando a tentativa ainda está no prazo: o atual, sem mudança.
- Texto quando a tentativa já venceu: "Você tem um gabarito de prova offline pendente. Preencha o gabarito digital para registrar seu resultado."

"Vencida" = `Date.parse(effective_deadline) < Date.now()` no momento do render. Não precisa de timer para reavaliar com a página aberta.

## Escopo de arquivos

Pode alterar:

- `src/pages/SimuladosPage.tsx`
- `src/pages/SimuladosPage.test.tsx`
- `src/lib/offline-attempt-cache.ts` (só se quiser pôr ali um helper puro, tipo `isOfflineAttemptExpired(attempt, now)`), e o arquivo de teste correspondente, criando se não existir

Não alterar: `src/hooks/useOfflineAttempt.ts`, `src/services/offlineApi.ts`, `AnswerSheetPage`, `SimuladoDetailPage`, qualquer coisa em `supabase/`.

Se a correção parecer exigir arquivo fora dessa lista, parar e relatar qual arquivo e por quê, sem tocar nele.

## Fora do escopo

- Encerrar ou limpar as 2.747 tentativas `offline_pending` vencidas no banco. Depende de decisão de produto ainda aberta.
- Mudar a rotina de manutenção para tratar tentativa offline.
- Qualquer mudança de layout ou estilo.

## Testes (TDD)

Escrever primeiro, em `src/pages/SimuladosPage.test.tsx`. O mock atual de `useOfflineAttempt` devolve `activeAttempt: null` fixo: trocar por um valor controlável (padrão `vi.hoisted` já usado no arquivo) sem quebrar os 5 testes existentes.

Casos novos, com um simulado `available` em destaque:

1. Prova offline pendente de outro simulado, vencida: o botão "Iniciar Simulado" existe e está habilitado; não existe "Prova em andamento".
2. Prova offline pendente de outro simulado, dentro do prazo: botão "Prova em andamento" desabilitado.
3. Prova offline pendente vencida: a faixa aparece com o texto novo e o botão "Preencher agora".
4. Prova offline pendente dentro do prazo: a faixa aparece com o texto atual.
5. Sem prova offline pendente: botão habilitado, sem faixa.

Usar datas fixas e `vi.useFakeTimers`/`vi.setSystemTime` (ou injetar o "agora") para não depender do relógio.

Rodar só o escopo:

```
npx vitest run src/pages/SimuladosPage.test.tsx
```

e o teste do helper, se criado. Suíte completa, `tsc` e build ficam com o orquestrador depois do job.

## Critério de aceite

- Os 5 casos acima passam, e os 5 testes que já existiam continuam passando.
- Diff restrito aos arquivos do escopo.
- Nenhuma mudança visual além do texto da faixa no caso vencido.
- Conferência manual pelo orquestrador ou pelo Felipe: uma conta com `offline_pending` antiga vê o botão do simulado aberto habilitado.

## Regras fixas do prompt do OpenCode

- Proibido: git que altere estado, instalar pacotes, acessar a rede, ler ou alterar `.env`, mexer fora do escopo, usar subagentes internos ("General Agent").
- Exigido: TDD e relatório final (o que mudou, arquivos, saída dos testes, o que ficou de fora).
- RETOMADA: se a execução for relançada, rodar `git status`, revisar os arquivos parciais do escopo e continuar deles, sem recomeçar.

Entrega: branch própria com commit, sem push, MR ou merge. Felipe faz o merge.
