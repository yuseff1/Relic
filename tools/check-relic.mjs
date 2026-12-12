import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(join(root, file), 'utf8')
const skills = JSON.parse(read('skills-lock.json')).skills
const fail = reason => { throw new Error(reason) }
const rules = read('AGENTS.md')
const index = read('SKILLS.md')
for (const file of ['.agent', 'GEMINI.md', 'DESIGN.md', '.agents/LICENSE-Emil.txt', '.agents/LICENSE-Jakub.txt']) {
  if (!read(file).trim()) fail('Empty file ' + file)
}
if (read('MASTER_PROMPT.md').match(/^# \d\d\. /gm)?.length !== 22) fail('Incomplete master prompt')

for (const [source, count] of [['emilkowalski/skills', 22], ['jakubkrehel/skills', 17]]) {
  if (Object.values(skills).filter(item => item.source === source).length !== count)
    fail('Check skill count for ' + source)
}
for (const [name, entry] of Object.entries(skills)) {
  const skill = read('.agents/skills/' + name + '/SKILL.md')
  if (!skill.split(/\r?\n/).includes('name: ' + name) || !index.includes(name) || !entry.commit)
    fail('Missing route, pin or mismatched skill ' + name)
}
for (const topic of ['ui','typography','colors','accessibility','layout','writing','motion','interface']) {
  const name = 'better-' + topic
  if (!skills[name] || !rules.includes('.agents/skills/' + name + '/SKILL.md')) fail('Missing ' + name)
}

const skip = new Set(['.git','.agents','node_modules','dist','build','.next','coverage','target','.vite'])
const stock = /["'](?:lucide(?:-[\w-]+)?|@(?:lucide|heroicons|phosphor-icons|tabler|fortawesome)\/[^"']+|@mui\/icons-material|react-icons|phosphor-react|@iconify\/react)(?:\/[^"']*)?["']/i
function inspect(dir) {
  for (const file of readdirSync(join(root, dir), {withFileTypes: true})) {
    if (file.isSymbolicLink() || skip.has(file.name)) continue
    const path = join(dir, file.name)
    if (file.isDirectory()) inspect(path)
    else if (file.name === 'package.json' || /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html)$/.test(file.name)) {
      if (stock.test(read(path))) fail('Stock icon reference in ' + path)
    }
  }
}
inspect('.')
console.log('Relic checks passed: 22 sections, 39 skills, 8 fundamentals, no detected stock icon package references.')
