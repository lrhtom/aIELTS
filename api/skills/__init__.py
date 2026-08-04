"""
AI Skills - the central module for every AI skill prompt
=============================================
Partitioned by domain:
  speaking/  - speaking practice
  writing/   - writing practice
  listening/ - listening practice
  assistant/ - the personal agent / router / react agent
  creative/  - the creative workshop
"""

from .speaking import *  # noqa: F401,F403
from .writing import *  # noqa: F401,F403
from .listening import *  # noqa: F401,F403
from .assistant import *  # noqa: F401,F403
from .creative import *  # noqa: F401,F403
