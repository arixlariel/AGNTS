// Qué hace cada herramienta, se llame como se llame en cada editor. Sin DOM: la usan el navegador y el servidor.
const ACTS = [
  ['edit', /^(edit\w*|multiedit|notebookedit|write|write_file|write_to_file|apply_patch|create_file|update_file|replace\w*|str_replace\w*)$/i],
  ['read', /^(read|read_file|view|view_file|view_image|cat)$/i],
  ['run', /^(bash|shell|powershell|cmd|terminal|exec|exec_command|shell_command|local_shell(_call)?|run_command)$/i],
  ['search', /^(grep|glob|ls|find|search|list|list_dir|grep_search|codebase_search|toolsearch)$/i],
  ['web', /^(webfetch|websearch|web_search|search_web|fetch|browser\w*|webview_browser)$/i],
  ['agent', /^(task|agent|spawn_agent|invoke_subagent|swarm)$/i],
  ['ask', /^(askuserquestion|ask_question|request_user_input\w*)$/i],
  ['approve', /^(exitplanmode|exit_plan_mode)$/i],
  ['plan', /^(plan|update_plan|enterplanmode|enter_plan_mode|todo\w*|update_steps|update_focus)$/i],
  ['wait', /^(wait|sleep|write_stdin|taskoutput|bashoutput|monitor|schedule|swarm_wait|manage_task)$/i],
  ['image', /^(generate_image|image_generation)$/i],
];
/** edit | read | run | search | web | agent | ask | approve | plan | wait | image, o «use» si no es ninguna conocida */
export const actOf = (name) => ACTS.find(([, re]) => re.test(name))?.[0] || 'use';

/** «Edit app.js» -> ['Edit', 'app.js'] */
export function splitTool(text) {
  const s = String(text ?? ''), i = s.indexOf(' ');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1).trim()];
}

const DID = { edit: 'Editó', read: 'Leyó', run: 'Ejecutó', search: 'Buscó', web: 'Consultó', agent: 'Delegó', ask: 'Preguntó', approve: 'Propuso un plan', plan: 'Planificó', wait: 'Esperó', image: 'Generó una imagen' };
/** Una acción en palabras, igual en el panel y en el buscador: ['Editó', 'app.js'], ['Pediste:', 'Arregla el menú'] */
export function describe(e, child = false) {
  if (e.kind !== 'tool') return [{ user: child ? 'Encargo:' : 'Pediste:', say: 'Dijo:', err: 'Falló:' }[e.kind] || '', e.text];
  const [name, arg] = splitTool(e.text);
  return [DID[actOf(name)] || `Usó ${name}`, arg];
}
