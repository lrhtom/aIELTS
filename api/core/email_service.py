"""
Email verification code service
Sends mail through the Resend HTTP API and stores the code in the cache (valid for 5 minutes)
"""
import os
import random
import string
import requests
from django.core.cache import cache
from django.contrib.auth import get_user_model

User = get_user_model()

RESEND_API_KEY = os.environ.get('RESEND_API_KEY', '')
EMAIL_FROM = os.environ.get('EMAIL_FROM', 'onboarding@resend.dev')
CODE_EXPIRE_SECONDS = 300  # 5 minutes

def _generate_code(length=6) -> str:
    """Generate a numeric verification code of the given length"""
    return ''.join(random.choices(string.digits, k=length))

from .redis_client import get_redis

def _cache_key(email: str) -> str:
    return f'email_verify_code:{email.lower()}'

def send_verification_code(email: str, username: str) -> tuple[bool, str]:
    """
    Send a verification code to an email address.
    Returns (success: bool, message: str)
    """
    code = _generate_code()
    redis = get_redis()
    
    try:
        # Using Upstash Redis, where the expiry is in seconds
        redis.set(_cache_key(email), code, ex=CODE_EXPIRE_SECONDS)
    except Exception as e:
        print(f"[EmailService] Redis error: {str(e)}")
        # If Redis fails, fall back to memory (optional, though Redis should normally be highly available)
        # The choice here is to log it and still try to send the mail, rather than erroring out
        return False, f"Cache service error: {str(e)}"

    html_content = f"""
    <div style="font-family: 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 40px 32px; background: #fff; border-radius: 16px; border: 1px solid #e8ecf0;">
        <h1 style="font-size: 24px; font-weight: 700; color: #1a1a2e; margin: 0 0 8px 0;">aIELTS 验证码</h1>
        <p style="color: #64748b; font-size: 15px; margin: 0 0 32px 0;">Hi <strong>{username}</strong>，感谢注册 aIELTS！</p>
        <div style="background: linear-gradient(135deg, #f0f5ff, #e8edff); border-radius: 12px; padding: 28px; text-align: center; margin-bottom: 24px;">
            <p style="color: #3b5bdb; font-size: 14px; margin: 0 0 8px 0; letter-spacing: 1px; text-transform: uppercase;">你的验证码</p>
            <p style="font-size: 48px; font-weight: 800; letter-spacing: 12px; color: #1a1a2e; margin: 0; font-variant-numeric: tabular-nums;">{code}</p>
        </div>
        <p style="color: #94a3b8; font-size: 13px; text-align: center; margin: 0;">验证码 <strong>5 分钟</strong>内有效，请勿泄露给他人。</p>
    </div>
    """

    try:
        resp = requests.post(
            'https://api.resend.com/emails',
            headers={
                'Authorization': f'Bearer {RESEND_API_KEY}',
                'Content-Type': 'application/json',
            },
            json={
                'from': EMAIL_FROM,
                'to': [email],
                'subject': f'【aIELTS】注册验证码: {code}',
                'html': html_content,
            },
            timeout=10,
        )
        if resp.status_code in (200, 201):
            return True, 'Code sent successfully'
        else:
            # Special handling for the common Resend onboarding errors
            error_data = resp.json() if resp.text.startswith('{') else {}
            if resp.status_code == 403 and 'onboarding@resend.dev' in EMAIL_FROM:
                return False, 'EMAIL_SERVICE_RESTRICTION: 使用测试域名只能向注册邮箱发送邮件，请在 Resend 验证域名并更新 EMAIL_FROM。'
            
            return False, f"Email service error ({resp.status_code}): {resp.text}"
    except Exception as e:
        return False, f'Network error: {str(e)}'

def verify_code(email: str, code: str) -> bool:
    """Check whether the verification code is correct, clearing it immediately if so"""
    try:
        redis = get_redis()
        stored = redis.get(_cache_key(email))
        # upstash-redis may return bytes or a string depending on the configuration, but it is usually a string
        if stored and str(stored) == str(code):
            redis.delete(_cache_key(email))
            return True
    except Exception as e:
        print(f"[EmailService] Redis verify error: {str(e)}")
    return False
