<?php

namespace App\Controllers\Api;

use App\Libraries\Notifier;
use App\Models\AnnouncementModel;
use App\Models\EmployeeModel;
use CodeIgniter\HTTP\ResponseInterface;

class Announcements extends BaseApiController
{
    private const MAX_MESSAGE_LENGTH = 500;

    public function index(): ResponseInterface
    {
        $m = new AnnouncementModel();
        return $this->paginate($m->adminListQuery(), fn ($row) => AnnouncementModel::map($row) + [
            'employeeIds' => $m->targetIds($row['id']),
        ]);
    }

    /** Saved as a draft unless `publish` is true. A client `requestId` makes retries safe. */
    public function create(): ResponseInterface
    {
        $b = $this->body();
        $data = $this->payload($b);
        if (is_string($data)) {
            return $this->fail($data);
        }

        $m = new AnnouncementModel();
        $id = $this->requestId($b) ?? $this->newId();
        if ($m->find($id)) {
            return $this->json(['announcement' => $this->detail($id)]);
        }
        $now = $this->now();
        $m->insert($data['row'] + [
            'id'         => $id,
            'status'     => 'draft',
            'created_by' => $this->user()['name'],
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $m->saveTargets($id, $data['employeeIds']);
        if (($b['publish'] ?? false) === true) {
            $this->publishAndNotify($m->find($id));
        }
        return $this->json(['announcement' => $this->detail($id)], 201);
    }

    public function update(string $id): ResponseInterface
    {
        $m = new AnnouncementModel();
        if (! $m->find($id)) {
            return $this->fail('Announcement not found.', 404);
        }
        $data = $this->payload($this->body());
        if (is_string($data)) {
            return $this->fail($data);
        }

        $m->update($id, $data['row'] + ['updated_at' => $this->now()]);
        $m->saveTargets($id, $data['employeeIds']);
        return $this->json(['announcement' => $this->detail($id)]);
    }

    /** Publishing is one-way and notifies recipients once; later edits do not re-notify. */
    public function publish(string $id): ResponseInterface
    {
        $m = new AnnouncementModel();
        $announcement = $m->find($id);
        if (! $announcement) {
            return $this->fail('Announcement not found.', 404);
        }
        if ($announcement['status'] === 'published') {
            return $this->fail('This announcement is already published.', 409, 'ALREADY_PUBLISHED');
        }

        $this->publishAndNotify($announcement);
        return $this->json(['announcement' => $this->detail($id)]);
    }

    /** A notification without a notice-board entry. Body: title, message, audience, employeeIds, requestId. */
    public function notify(): ResponseInterface
    {
        $b = $this->body();
        $data = $this->payload($b);
        if (is_string($data)) {
            return $this->fail($data);
        }
        $message = trim((string) ($b['message'] ?? ''));
        if ($message === '' || mb_strlen($message) > self::MAX_MESSAGE_LENGTH) {
            return $this->fail('Message is required (max ' . self::MAX_MESSAGE_LENGTH . ' characters).');
        }

        $id = $this->requestId($b) ?? $this->newId();
        $recipients = $this->recipientIds($data['row']['audience'], $data['employeeIds']);
        (new Notifier())->notify($recipients, 'message', $data['row']['title'], $message, 'message', $id, "message:{$id}", $this->user()['name']);
        return $this->json(['ok' => true, 'recipients' => count($recipients)], 201);
    }

    /** Employees that can be picked as recipients. Names only: no salary, phone or login data. */
    public function recipients(): ResponseInterface
    {
        $rows = (new EmployeeModel())->select('id, name, designation')->orderBy('name', 'ASC')->findAll();
        return $this->json(['employees' => $rows]);
    }

    private function publishAndNotify(array $announcement): void
    {
        $m = new AnnouncementModel();
        $id = $announcement['id'];
        $now = $this->now();
        $m->update($id, ['status' => 'published', 'published_at' => $now, 'updated_at' => $now]);

        (new Notifier())->notify(
            $this->recipientIds($announcement['audience'], $m->targetIds($id)),
            'announcement',
            $announcement['title'],
            mb_substr(trim(strip_tags((string) $announcement['content'])), 0, 140),
            'announcement',
            $id,
            "announcement:{$id}",
            $announcement['created_by']
        );
    }

    private function recipientIds(string $audience, array $selectedIds): array
    {
        return $audience === 'all' ? (new EmployeeModel())->findColumn('id') ?? [] : $selectedIds;
    }

    private function requestId(array $b): ?string
    {
        $id = $b['requestId'] ?? null;
        return is_string($id) && preg_match('/^[a-f0-9]{32}$/', $id) ? $id : null;
    }

    /** @return array|string validated fields, or an error message */
    private function payload(array $b): array|string
    {
        $title = trim((string) ($b['title'] ?? ''));
        if ($title === '' || mb_strlen($title) > 200) {
            return 'Title is required (max 200 characters).';
        }
        $audience = (string) ($b['audience'] ?? 'all');
        if (! in_array($audience, ['all', 'selected'], true)) {
            return 'Audience must be all or selected.';
        }
        $employeeIds = array_values(array_unique(array_filter((array) ($b['employeeIds'] ?? []), 'is_string')));
        if ($audience === 'selected') {
            if ($employeeIds === []) {
                return 'Select at least one employee for a targeted announcement.';
            }
            if ((new EmployeeModel())->whereIn('id', $employeeIds)->countAllResults() !== count($employeeIds)) {
                return 'One or more selected employees were not found.';
            }
        }

        return [
            'row' => [
                'title'    => $title,
                'content'  => trim((string) ($b['content'] ?? '')),
                'audience' => $audience,
            ],
            'employeeIds' => $audience === 'selected' ? $employeeIds : [],
        ];
    }

    private function detail(string $id): array
    {
        $m = new AnnouncementModel();
        return AnnouncementModel::map($m->find($id)) + ['employeeIds' => $m->targetIds($id)];
    }
}
