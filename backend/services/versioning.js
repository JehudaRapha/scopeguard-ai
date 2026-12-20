async function createScopeVersion(connection, { projectId, userId, summary, requestId = null }) {
  await connection.execute('SELECT id FROM projects WHERE id=? FOR UPDATE', [projectId]);
  const [[latest]] = await connection.execute('SELECT COALESCE(MAX(version_number), 0) AS version_number FROM scope_versions WHERE project_id = ?', [projectId]);
  const versionNumber = Number(latest.version_number) + 1;
  const [versionResult] = await connection.execute(
    'INSERT INTO scope_versions (project_id, version_number, change_summary, request_id, changed_by) VALUES (?, ?, ?, ?, ?)',
    [projectId, versionNumber, summary, requestId, userId]
  );
  const [scopes] = await connection.execute('SELECT * FROM baseline_scopes WHERE project_id = ? ORDER BY id', [projectId]);
  for (const scope of scopes) {
    await connection.execute(
      `INSERT INTO scope_version_items (version_id, source_scope_id, title, description, quantity, estimated_hours, included_revisions, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [versionResult.insertId, scope.id, scope.title, scope.description, scope.quantity, scope.estimated_hours, scope.included_revisions, scope.category]
    );
  }
  return { id: versionResult.insertId, version_number: versionNumber };
}

module.exports = { createScopeVersion };
