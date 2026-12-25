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
export const actOf = (name) => ACTS.find(([, re]) => re.test(name))?.[0] || 'use';

export function splitTool(text) {
  const s = String(text ?? ''), i = s.indexOf(' ');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1).trim()];
}

const DID = { edit: 'Edited', read: 'Read', run: 'Ran', search: 'Searched', web: 'Browsed', agent: 'Delegated', ask: 'Asked', approve: 'Proposed a plan', plan: 'Planned', wait: 'Waited', image: 'Generated an image' };
export function describe(e, child = false) {
  if (e.kind !== 'tool') return [{ user: child ? 'Task:' : 'You asked:', say: 'Said:', err: 'Failed:' }[e.kind] || '', e.text];
  const [name, arg] = splitTool(e.text);
  return [DID[actOf(name)] || `Used ${name}`, arg];
}
