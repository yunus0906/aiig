/**
 * 生成状态机（W14 §3）。用 reducer 表达六态，禁止用多个布尔值拼状态。
 */

export type TaskState = 'idle' | 'validating' | 'submitting' | 'processing' | 'completed' | 'failed';

export type TaskEvent =
  | { type: 'SUBMIT' }
  | { type: 'VALIDATION_FAILED'; reason?: string }
  | { type: 'ACCEPTED'; taskId: string }
  | { type: 'PROGRESS' }
  | { type: 'COMPLETED' }
  | { type: 'FAILED'; code: string; message: string }
  | { type: 'RESET' }
  | { type: 'RETRY' };

export type TaskMachineState = {
  state: TaskState;
  taskId: string | null;
  error: { code: string; message: string } | null;
  reason: string | null;
  startedAt: number | null;
};

export const initialTaskState: TaskMachineState = {
  state: 'idle',
  taskId: null,
  error: null,
  reason: null,
  startedAt: null,
};

export function taskReducer(state: TaskMachineState, event: TaskEvent): TaskMachineState {
  switch (event.type) {
    case 'SUBMIT':
      if (state.state !== 'idle' && state.state !== 'completed' && state.state !== 'failed') return state;
      return { ...state, state: 'validating', error: null, reason: null };

    case 'VALIDATION_FAILED':
      return { ...state, state: 'idle', reason: event.reason ?? null };

    case 'ACCEPTED':
      return {
        ...state,
        state: 'processing',
        taskId: event.taskId,
        error: null,
        startedAt: Date.now(),
      };

    case 'PROGRESS':
      return state.state === 'processing' ? state : { ...state, state: 'processing' };

    case 'COMPLETED':
      return { ...state, state: 'completed', error: null };

    case 'FAILED':
      return {
        ...state,
        state: 'failed',
        error: { code: event.code, message: event.message },
      };

    case 'RESET':
      return { ...initialTaskState };

    case 'RETRY':
      return { ...state, state: 'idle', error: null, taskId: null, startedAt: null };

    default:
      return state;
  }
}

/** 提交阶段的子状态由 submitting 表达：validating → submitting 由调用方连续 dispatch。 */
export function isBusy(state: TaskState): boolean {
  return state === 'validating' || state === 'submitting' || state === 'processing';
}