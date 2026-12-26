import unittest
from datetime import datetime
from unittest import mock

from generate_post.config.constants import TIMEZONE
from generate_post.core.use_cases.drafts import InvalidDraftError
from generate_post.core.use_cases.generate_weekly_digest_use_case import (
    GenerateWeeklyDigestUseCase,
)
from generate_post.tests.helpers import BODY, draft_json, news

NOW = datetime(2026, 10, 18, 19, 0, tzinfo=TIMEZONE)


class FakeTextGenerator:
    """Devolve respostas prontas, chamando o parse como o gerador real faz."""

    def __init__(self, *responses: str):
        self.responses = list(responses)
        self.prompts = []

    def generate(self, system, prompt, parse):
        self.prompts.append(prompt)
        return parse(self.responses.pop(0))


class GenerateWeeklyDigestUseCaseTest(unittest.TestCase):
    def _use_case(self, items, *responses, image="/assets/img/posts/capa.png"):
        news_source = mock.Mock()
        news_source.fetch_since.return_value = items
        self.images = mock.Mock()
        self.images.generate_image.return_value = image
        self.repository = mock.Mock()
        self.text = FakeTextGenerator(*responses)
        return GenerateWeeklyDigestUseCase(self.repository, self.text, self.images, news_source, clock=lambda: NOW)

    def test_links_citations_and_forces_taxonomy(self):
        content = " ".join(f"Fato {i} [{i}]." for i in range(1, 7)) + " " + BODY
        response = draft_json(
            title="Resumo da Semana: testes", categories=["outra"], tags=["ia"], content=content
        )

        post = self._use_case(news(12), response).execute()

        self.assertEqual(post.categories, ["noticias", "tecnologia", "resumo-semanal"])
        self.assertEqual(post.tags, ["resumo-semanal", "ia"])
        self.assertIn("[1](https://example.com/1)", post.content)
        self.assertIn("## Fontes", post.content)
        self.assertIn("[12] Notícia 12", self.text.prompts[0])

    def test_builds_post_with_ascii_slug_and_default_image(self):
        content = " ".join(f"Fato {i} [{i}]." for i in range(1, 7)) + " " + BODY
        response = draft_json(title="Resumo da Semana: Ação e Reação", content=content)

        # image=None: todos os modelos de imagem falharam
        post = self._use_case(news(12), response, image=None).execute()

        self.assertEqual(post.filename, "_posts/2026-10-18-resumo-da-semana-acao-e-reacao.md")
        self.assertEqual(post.image_path, "/assets/img/posts/ia-generated.png")
        self.assertEqual(post.date, NOW)
        self.images.generate_image.assert_called_once_with("a crab guarding memory blocks")
        self.repository.save_post.assert_called_once_with(post)

    def test_rejects_digest_that_ignores_the_news(self):
        use_case = self._use_case(news(12), draft_json(content="Sem citar nada. " + BODY))
        with self.assertRaises(InvalidDraftError):
            use_case.execute()
        self.repository.save_post.assert_not_called()

    def test_requires_enough_news(self):
        with self.assertRaises(RuntimeError):
            self._use_case(news(3)).execute()


if __name__ == "__main__":
    unittest.main()
