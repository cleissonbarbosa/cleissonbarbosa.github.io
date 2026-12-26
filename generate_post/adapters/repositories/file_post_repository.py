import json
import logging
from datetime import datetime
from pathlib import Path

from generate_post.core.domain.entities.post import Post
from generate_post.core.domain.interfaces.post_repository import (
    PostRepositoryInterface,
)

logger = logging.getLogger(__name__)

_GENERATED_BY = (
    "\n\n---\n\n"
    "_Este post foi totalmente gerado por uma IA autônoma, "
    "sem intervenção humana._\n\n"
    "[Veja o código que gerou este post]"
    "(https://github.com/cleissonbarbosa/"
    "cleissonbarbosa.github.io/blob/main/"
    'generate_post/README.md){:target="_blank"}\n'
)


def _yaml_str(value: str) -> str:
    """Serializa uma string como escalar YAML entre aspas duplas.

    Strings JSON são escalares YAML válidos: nenhum texto vindo do modelo
    consegue virar Hash ou quebrar o front matter.
    """
    return json.dumps(value, ensure_ascii=False)


def _yaml_list(values: list[str]) -> str:
    return "[" + ", ".join(_yaml_str(v) for v in values) + "]"


class FilePostRepository(PostRepositoryInterface):
    """Implementação do repositório de posts usando sistema de arquivos"""

    def save_post(self, post: Post) -> bool:
        """Salva um post como arquivo markdown"""
        if not post.filename:
            raise ValueError("Post.filename é obrigatório para salvar")

        full_path = Path(post.filename)
        full_path.parent.mkdir(parents=True, exist_ok=True)

        date = post.date or datetime.now().astimezone()
        title = _yaml_str(post.title)
        lines = [
            "---",
            f"title: {title}",
            "author: ia",
            f"date: {date:%Y-%m-%d %H:%M:%S %z}",
        ]
        if post.description:
            lines.append(f"description: {_yaml_str(post.description)}")
        lines += [
            "image:",
            f"  path: {post.image_path}",
            f"  alt: {title}",
            f"categories: {_yaml_list(post.categories)}",
            f"tags: {_yaml_list(post.tags + ['ai-generated'])}",
            "---",
            "",
            "",
        ]

        full_path.write_text(
            "\n".join(lines) + post.content.strip() + _GENERATED_BY,
            encoding="utf-8",
        )

        logger.info("Post gerado: %s", post.filename)
        logger.info("Imagem do post: %s", post.image_path)
        return True
