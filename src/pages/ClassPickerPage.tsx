import type { TeacherClass } from '../api/client'

export function ClassPickerPage({ classes }: { classes: TeacherClass[] }) {
  return (
    <section className="narrow">
      <h2>어느 반으로 갈까요?</h2>
      <div className="mode-cards">
        {classes.map((c) => (
          <a key={c.class_id} className="mode-card" href={`#/class/${c.class_id}/upload`}>
            <b>{c.name}</b>
          </a>
        ))}
      </div>
    </section>
  )
}
