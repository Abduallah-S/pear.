const dateLabel = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full',
  timeZone: 'UTC',
});

export async function selectTripDates(
  page,
  duration,
  { keepStart = false } = {},
) {
  const [year, month] = await page.evaluate(() => {
    const today = new Date();
    return [today.getFullYear(), today.getMonth()];
  });

  const fields = keepStart
    ? [['End date', duration]]
    : [
        ['Start date', 1],
        ['End date', duration],
      ];
  for (const [field, day] of fields) {
    await page.getByRole('button', { name: field, exact: true }).click();
    const calendar = page.getByRole('dialog', {
      name:
        field === 'Start date' ? 'Choose a start date' : 'Choose an end date',
    });
    await calendar
      .getByRole('button', {
        name: dateLabel.format(new Date(Date.UTC(year, month, day))),
        exact: true,
      })
      .click();
  }
}
