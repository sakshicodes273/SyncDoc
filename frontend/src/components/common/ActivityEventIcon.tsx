import {
  Activity,
  CircleCheck,
  FilePlus2,
  MessageSquareText,
  Pencil,
  Settings2,
  UserPlus,
} from 'lucide-react'

export function ActivityEventIcon({
  action,
  className,
  size = 14,
}: {
  action: string
  className: string
  size?: number
}) {
  let Icon = Activity
  let tone = 'blue'

  if (action.includes('COMMENT')) {
    Icon = MessageSquareText
    tone = 'purple'
  } else if (action.includes('MEMBER')) {
    Icon = UserPlus
    tone = 'amber'
  } else if (action.includes('REVISION')) {
    Icon = CircleCheck
    tone = 'green'
  } else if (action.includes('UPDATED')) {
    Icon = Pencil
    tone = 'green'
  } else if (action.includes('CREATED')) {
    Icon = FilePlus2
  } else if (action.includes('SETTINGS')) {
    Icon = Settings2
  }

  return (
    <span className={`${className} activity-tone-${tone}`} aria-hidden="true">
      <Icon size={size} />
    </span>
  )
}
