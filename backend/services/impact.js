function calculateImpact({ hours, hourlyRate, expenses, days, budget, deadline, capacity }) {
  const laborCost = roundMoney(hours * hourlyRate);
  const totalCost = roundMoney(laborCost + expenses);
  const newValue = roundMoney(budget + totalCost);
  const projectedDeadline = deadline ? addDays(deadline, days) : null;
  const deadlineImpact = days === 0 ? 'none' : !deadline ? 'deadline_not_set' : projectedDeadline ? `${days}_day_extension` : 'deadline_out_of_range';
  const capacityImpact = capacity === null ? 'capacity_not_provided' : hours > capacity ? 'over_capacity' : 'within_capacity';
  return { labor_cost: laborCost, total_additional_cost: totalCost, estimated_new_project_value: newValue, projected_deadline: projectedDeadline, deadline_impact: deadlineImpact, capacity_impact: capacityImpact };
}

function roundMoney(value) { return Math.round((value + Number.EPSILON) * 100) / 100; }
function addDays(dateValue, days) {
  try {
    const date = new Date(`${String(dateValue).slice(0, 10)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const result = date.toISOString().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : null;
  } catch (_) { return null; }
}

module.exports = { calculateImpact, roundMoney };
