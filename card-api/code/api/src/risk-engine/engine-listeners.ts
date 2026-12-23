// Engine-listeners accessor shim.
//
// The Wave-0 RED regression spec (`__tests__/listener-order.spec.ts`, plan
// 08-01) imports `getListenerAttachOrder` from `../engine-listeners`. The
// single explicit attach site lives at `sim/attach-listeners.ts`; this module
// re-exports the order accessor + attach surface at the path the spec expects,
// so the RED spec turns GREEN against the real lifted attach site (not a
// re-stated constant).

export {
  attachListeners,
  getListenerAttachOrder,
  LISTENER_ATTACH_ORDER,
} from './sim/attach-listeners';
