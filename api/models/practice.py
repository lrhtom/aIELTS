"""Practice-related records: speaking topic bank/history, writing service records, AI question bank."""
from django.conf import settings
from django.db import models

from .user import User


class SpeakingScenarioHistory(models.Model):
    """
     noqa: BLE001 - a failed log write must not take down the generation
    """
    topic = models.CharField(max_length=500, verbose_name="场景主题")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="生成时间")

    class Meta:
        db_table = 'speaking_scenario_history'
        verbose_name = '口语随机场景历史'
        verbose_name_plural = '口语随机场景历史列表'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.topic[:50]} ({self.created_at})"


class SpeakingTopicBank(models.Model):
    """
    Globally shared history of generated speaking scenarios, stopping the AI from repeating itself.
    Global Education IELTS speaking question bank (September-December 2025)
    """
    part = models.SmallIntegerField(verbose_name="考试部分 (1/2/3)")
    category = models.CharField(max_length=100, verbose_name="大类标签")
    date = models.CharField(max_length=100, blank=True, verbose_name="日期批次")
    topic_en = models.CharField(max_length=300, blank=True, verbose_name="英文话题名")
    topic_zh = models.CharField(max_length=300, blank=True, verbose_name="中文话题名")
    questions_json = models.JSONField(default=list, verbose_name="问题列表（Part 1/3）")
    cue_card = models.TextField(blank=True, verbose_name="Cue Card 描述（Part 2）")
    bullet_points_json = models.JSONField(default=list, verbose_name="提示要点（Part 2）")
    times_used = models.IntegerField(default=0, verbose_name="已使用次数")
    is_active = models.BooleanField(default=True, verbose_name="是否启用")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="入库时间")

    class Meta:
        db_table = 'speaking_topic_bank'
        verbose_name = '口语题库'
        verbose_name_plural = '口语题库列表'
        indexes = [
            models.Index(fields=['part', 'is_active', 'times_used'], name='idx_sp_bank_part_active_used'),
        ]

    def __str__(self):
        name = self.topic_en or self.topic_zh
        return f'[Part{self.part}] {name[:60]}'


class WritingServiceRecord(models.Model):
    SERVICE_CHOICES = [
        ('correction', '作文批改'),
        ('task1_teacher', '小作文老师'),
        ('task2_teacher', '大作文老师'),
        ('opinion_drill', '观点题特训'),
        ('typing_chat', '打字聊天'),
    ]
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='writing_records')
    service_type = models.CharField(max_length=50, choices=SERVICE_CHOICES, verbose_name='服务类型')
    title = models.CharField(max_length=255, verbose_name='记录标题')
    content = models.JSONField(verbose_name='生成内容')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='创建时间')

    class Meta:
        db_table = 'writing_service_records'
        verbose_name = '写作服务记录'
        verbose_name_plural = '写作服务记录'
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.user.username} - {self.get_service_type_display()} - {self.title}'


class AIQuestion(models.Model):
    """Contains every real Part 1, Part 2 and Part 3 question; when the AI picks one it prefers the least-used (times_used).

    An AI question bank entry: the generated listening / reading / writing / speaking output plus the user's most recent answer.
      A speaking row means something slightly different from the other skills:
      - content_json  = the session configuration (mode, questions/cue card, scenario, vocabulary and so on)
      - user_answer_json = the full conversation record {'chatHistory': [...], ...}, overwritten every turn
    """

    SKILL_READING = 'reading'
    SKILL_LISTENING = 'listening'
    SKILL_WRITING = 'writing'
    SKILL_SPEAKING = 'speaking'
    SKILL_MOCK = 'mock'
    SKILL_CHOICES = [
        (SKILL_READING, '阅读'),
        (SKILL_LISTENING, '听力'),
        (SKILL_WRITING, '写作'),
        (SKILL_SPEAKING, '口语'),
        (SKILL_MOCK, '全套模拟'),
    ]

    STATUS_GENERATING = 'generating'
    STATUS_READY = 'ready'
    STATUS_FAILED = 'failed'
    STATUS_CHOICES = [
        (STATUS_GENERATING, '生成中'),
        (STATUS_READY, '已完成'),
        (STATUS_FAILED, '生成失败'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='ai_questions',
        verbose_name='用户',
    )
    #- ai_feedback_json = the final summary (per-dimension averages plus the overall band); non-empty means 'has a result'
    # Full mock: the mock parent row (skill='mock') links its four children; a child's parent points at the parent row,
    parent = models.ForeignKey(
        'self',
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='children',
        verbose_name='所属全套模拟',
    )
    skill = models.CharField(max_length=20, choices=SKILL_CHOICES, verbose_name='技能类型')
    subtype = models.CharField(max_length=50, blank=True, default='', verbose_name='子类型')
    title = models.CharField(max_length=300, blank=True, default='', verbose_name='展示标题')
    content_json = models.JSONField(default=dict, verbose_name='生成内容')
    user_answer_json = models.JSONField(null=True, blank=True, verbose_name='用户作答')
    ai_feedback_json = models.JSONField(null=True, blank=True, verbose_name='AI 反馈/评分')
    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default=STATUS_READY,
        verbose_name='生成状态',
    )
    error_message = models.TextField(blank=True, default='', verbose_name='失败原因')
    # and deleting the parent cascades away the whole set. An ordinary single-skill question has parent NULL.
    # Site-wide template question: an admin designates one in the bank, at most one per skill (listening/reading/
    # writing/speaking), visible to every user on that tab. Someone else opening it does not share this row (a row
    is_template = models.BooleanField(default=False, db_index=True, verbose_name='全站模板题')
    # holds a single user_answer_json and sharing would overwrite), but copies it under their own name - see template_source.
    template_source = models.ForeignKey(
        'self',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='template_copies',
        verbose_name='复制自模板题',
    )
    favorited_at = models.DateTimeField(null=True, blank=True, verbose_name='收藏时间')
    answered_at = models.DateTimeField(null=True, blank=True, verbose_name='首次作答时间')
    last_attempt_at = models.DateTimeField(null=True, blank=True, verbose_name='最近作答时间')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='生成时间')

    class Meta:
        db_table = 'ai_questions'
        verbose_name = 'AI 题库题目'
        verbose_name_plural = 'AI 题库题目'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'skill', '-created_at'], name='idx_aiq_user_skill_created'),
            models.Index(fields=['status', 'created_at'], name='idx_aiq_status_created'),
            # Which template this row is a personal copy of. Used to deduplicate: one user copies one template only once.
            models.Index(fields=['is_template', 'skill'], name='idx_aiq_template_skill'),
        ]

    def __str__(self):
        return f'[{self.skill}] {self.title or self.id} ({self.user.username})'
