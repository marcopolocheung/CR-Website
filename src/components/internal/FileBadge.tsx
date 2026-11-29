import { fileKind } from '@/lib/files'
import styles from './file-badge.module.css'

/** The extension is always written out, so color is never the only cue. */
export default function FileBadge({ name }: { name: string }) {
  return <span className={styles.badge} data-file-kind={fileKind(name)}>{name.split('.').pop()!.toUpperCase()}</span>
}
