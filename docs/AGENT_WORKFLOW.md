# Flujo de Trabajo con Agentes y GitHub

Este repositorio está diseñado para trabajar en **modo híbrido**:

1. **Este chat central (Orquestador):**
   - Mantiene la visión global, el orden de las fases, las decisiones de arquitectura y el seguimiento de `docs/TASKS.md`.
   - Puede lanzar **subagentes** en paralelo para tareas independientes (por ejemplo, `T-01` y `T-02` al mismo tiempo) o usar `/teamwork` / `/swarm` cuando haya varias pantallas o módulos independientes.

2. **Chats independientes por tarea (opcional):**
   - Si abres un chat nuevo para una tarea puntual, solo dile:
     > *"Lee `AGENTS.md`, `docs/ARCHITECTURE.md` y ejecuta la tarea **T-XX** de `docs/TASKS.md`."*
   - Como todo el contexto vive en el repositorio, el agente sabrá exactamente qué hacer, qué archivos tocar y qué criterios cumplir.

## Flujo recomendado por cada tarea / hito

1. **Antes de empezar:** Verifica en `docs/TASKS.md` que las dependencias de la tarea estén `[x]`.
2. **Implementación:** El agente implementa la tarea y verifica compilación/typecheck/tests.
3. **Cierre y versión en GitHub:**
   - Revisa cambios (`git status`, `git diff`).
   - Marca la tarea como `[x]` en `docs/TASKS.md`.
   - Haz commit con Conventional Commits (`feat: ...`, `chore: ...`) y `git push`.
