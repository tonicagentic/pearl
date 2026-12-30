import {
  AlarmClock,
  Bell,
  CalendarDays,
  Camera,
  CheckCheck,
  CircleDollarSign,
  FileText,
  Folder,
  Inbox,
  Mail,
  MessageCircle,
  Paperclip,
  Send,
  Smartphone,
} from "lucide-react";
import styles from "./home.module.css";

const rows = [
  [],
  [null, null, Mail, Camera, null, CalendarDays, FileText],
  [null, Inbox, AlarmClock, MessageCircle, null, Bell, Send, Paperclip],
  [null, null, Folder, CircleDollarSign, null, Smartphone, CheckCheck],
  [],
];

export function Keycaps({ compact = false }: { readonly compact?: boolean }) {
  return (
    <div className={styles.keys} aria-hidden>
      {rows.map((row, i) => (
        <div key={i}>
          {Array.from({ length: 9 }, (_, j) => {
            const Icon = compact ? null : row[j];
            return <span key={j}>{Icon && <Icon />}</span>;
          })}
        </div>
      ))}
    </div>
  );
}
