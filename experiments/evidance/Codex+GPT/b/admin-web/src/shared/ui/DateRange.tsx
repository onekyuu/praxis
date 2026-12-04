export function DateRange({
  startDate,
  endDate,
  onChange,
}: {
  startDate: string;
  endDate: string;
  onChange: (value: { startDate: string; endDate: string }) => void;
}) {
  return (
    <>
      <label>
        起始日期
        <input
          type="date"
          value={startDate}
          max={endDate || undefined}
          onChange={(event) =>
            onChange({ startDate: event.target.value, endDate })
          }
        />
      </label>
      <label>
        结束日期
        <input
          type="date"
          value={endDate}
          min={startDate || undefined}
          onChange={(event) =>
            onChange({ startDate, endDate: event.target.value })
          }
        />
      </label>
    </>
  );
}
