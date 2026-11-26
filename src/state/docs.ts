import { store } from './store';
import { dropSession } from './sessions';

export function closeDoc(id: string) {
  dropSession(id);
  store.closeDoc(id);
}
