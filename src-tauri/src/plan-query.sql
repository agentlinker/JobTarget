SELECT json_object(
  'id',p.id,'goalId',p.goal_id,'title',p.title,'status',p.status,'version',p.version,
  'baseGoalVersion',p.base_goal_version,'uncovered',json(p.uncovered),'milestones',json(p.milestones),'replan',json(p.replan),
  'tasks',(SELECT json_group_array(json(item)) FROM (
    SELECT json_object('id',t.id,'title',t.title,'topicId',t.topic_id,'kind',t.kind,'minutes',t.minutes,'priority',t.priority,
      'acceptance',t.acceptance,'rationale',t.rationale,'stage',t.stage,'status',t.status,'actualMinutes',t.actual_minutes,
      'startDate',t.start_date,'endDate',t.end_date,
      'dependencies',(SELECT json_group_array(dependency_id) FROM task_dependencies WHERE plan_id=t.plan_id AND task_id=t.id),
      'allocations',(SELECT json_group_array(json(entry)) FROM (
        SELECT json_object('date',date,'minutes',minutes) AS entry FROM allocations WHERE plan_id=t.plan_id AND task_id=t.id ORDER BY date))) AS item
    FROM tasks t WHERE t.plan_id=p.id ORDER BY t.rowid)))
FROM plans p WHERE p.goal_id=? ORDER BY p.rowid DESC
