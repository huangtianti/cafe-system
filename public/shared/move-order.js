// Moves an order to another status. The cashier and the kitchen both use this.
import { api } from './api.js';
import { text } from './language.js';
import { showDone, showProblem } from './message.js';

// The step before each status. An accepted order does not go back to the customer.
export const STEP_BACK = { preparing: 'new', ready: 'preparing', served: 'ready' };

const save = ({ id, version }, status) => (
  api(`/api/staff/orders/${id}/status`, { method: 'PUT', body: { version, status } })
);

export async function moveOrder(event, order, status, reload) {
  const pressed = event.currentTarget;
  pressed.disabled = true;
  try {
    await save(order, status);
    const undo = async () => {
      // Each change makes the version one higher.
      await save({ id: order.id, version: order.version + 1 }, order.status).catch(showProblem);
      await reload();
    };
    showDone(text('orderMoved', { number: order.number, status: text(`status_${status}`) }),
      STEP_BACK[status] === order.status && undo);
  } catch (error) {
    showProblem(error);
    pressed.disabled = false;
  }
  await reload();
}
