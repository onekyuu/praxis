import { ownerName, type PageProps } from '../../app/desk';
import { channels } from '../../channels';

const prefixes: Record<string, string> = { inbox: 'IN', sms: 'SM', phone: 'PH' };

export function Notifications({ desk, save }: PageProps) {
  return (
    <ul>
      {desk.visits.map((visit) => {
        const recipient = visit.notice?.recipient ?? ownerName(desk, visit.owner);
        return (
          <li key={visit.id}>
            {visit.time} {visit.place} · {recipient}
            {visit.notice ? (
              <span>已发送 · {visit.notice.receipt}</span>
            ) : (
              channels.map((channel) => (
                <button
                  key={channel.id}
                  onClick={() =>
                    save(
                      {
                        visits: desk.visits.map((item) =>
                          item.id === visit.id
                            ? {
                                ...item,
                                notice: {
                                  recipient,
                                  receipt: prefixes[channel.id] + '-' + visit.id,
                                },
                              }
                            : item,
                        ),
                      },
                      '通知',
                      recipient,
                    )
                  }
                >
                  {channel.label}通知
                </button>
              ))
            )}
          </li>
        );
      })}
    </ul>
  );
}
